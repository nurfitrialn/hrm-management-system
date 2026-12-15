-- HRM Management System: initial PostgreSQL schema
-- Apply through Supabase SQL Editor or Supabase CLI migrations.
-- No employee or payroll data is seeded in this migration.

create extension if not exists pgcrypto;

create table if not exists public.departments (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.positions (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  employee_group text not null check (employee_group in ('OPERATOR','LEADER','MANAGEMENT','OTHER')),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.employees (
  id uuid primary key default gen_random_uuid(),
  npk text not null unique,
  full_name text not null,
  email text,
  phone text,
  placement text,
  department_id uuid references public.departments(id),
  position_id uuid references public.positions(id),
  employment_type text,
  employment_status text not null default 'ACTIVE' check (employment_status in ('ACTIVE','INACTIVE','RESIGNED','CONTRACT_ENDED')),
  join_date date not null,
  end_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  employee_id uuid unique references public.employees(id),
  full_name text not null,
  role text not null check (role in ('SUPER_ADMIN','ADMIN','HRD','FINANCE','MANAGER','EMPLOYEE')),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.shifts (
  id uuid primary key default gen_random_uuid(),
  shift_code text not null unique,
  shift_name text not null,
  start_time time not null,
  end_time time not null,
  break_minutes integer not null default 50 check (break_minutes >= 0),
  is_overnight boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

insert into public.shifts (shift_code, shift_name, start_time, end_time, break_minutes, is_overnight)
values
  ('S1','Shift 1','08:00','16:00',50,false),
  ('S2','Shift 2','16:00','00:00',50,true)
on conflict (shift_code) do nothing;

create table if not exists public.work_schedules (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id),
  shift_id uuid references public.shifts(id),
  work_date date not null,
  schedule_status text not null default 'SCHEDULED' check (schedule_status in ('SCHEDULED','DAY_OFF','HOLIDAY')),
  notes text,
  created_by uuid references public.user_profiles(id),
  created_at timestamptz not null default now(),
  unique (employee_id, work_date)
);

create table if not exists public.attendance_imports (
  id uuid primary key default gen_random_uuid(),
  file_name text not null,
  file_hash text,
  source_device text not null default 'SOLUTION',
  imported_by uuid references public.user_profiles(id),
  imported_at timestamptz not null default now(),
  total_rows integer not null default 0,
  accepted_rows integer not null default 0,
  rejected_rows integer not null default 0,
  status text not null default 'UPLOADED' check (status in ('UPLOADED','VALIDATED','PROCESSED','FAILED'))
);

create table if not exists public.attendance_raw_logs (
  id uuid primary key default gen_random_uuid(),
  import_id uuid not null references public.attendance_imports(id) on delete restrict,
  npk text not null,
  scan_at timestamptz not null,
  device_user_id text,
  raw_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (import_id, npk, scan_at)
);

create index if not exists idx_attendance_raw_npk_scan on public.attendance_raw_logs(npk, scan_at);

create table if not exists public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id),
  work_schedule_id uuid not null references public.work_schedules(id),
  attendance_date date not null,
  check_in timestamptz,
  check_out timestamptz,
  late_minutes integer not null default 0 check (late_minutes >= 0),
  effective_work_minutes integer not null default 0 check (effective_work_minutes >= 0),
  status text not null default 'PENDING' check (status in ('PENDING','PRESENT','LATE','ABSENT','SICK','LEAVE','PERMISSION','MISSING_IN','MISSING_OUT','HOLIDAY')),
  verification_status text not null default 'UNVERIFIED' check (verification_status in ('UNVERIFIED','VERIFIED','LOCKED')),
  verified_by uuid references public.user_profiles(id),
  verified_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (employee_id, work_schedule_id)
);

create index if not exists idx_attendance_date on public.attendance_records(attendance_date);

create table if not exists public.leave_types (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  annual_quota_days numeric(5,2),
  requires_document boolean not null default false,
  is_paid boolean not null default true,
  is_active boolean not null default true
);

insert into public.leave_types (code,name,annual_quota_days,requires_document,is_paid)
values
  ('ANNUAL','Cuti Tahunan',12,true,true),
  ('MARRIAGE','Cuti Menikah',3,true,true),
  ('PARENT_DEATH','Orang Tua Meninggal',2,true,true),
  ('WIFE_DELIVERY','Istri Melahirkan',3,true,true),
  ('SICK','Sakit dengan SKD',null,true,true),
  ('UNPAID','Izin Tidak Dibayar',null,false,false)
on conflict (code) do nothing;

create table if not exists public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id),
  leave_type_id uuid not null references public.leave_types(id),
  start_date date not null,
  end_date date not null,
  requested_days numeric(5,2) not null check (requested_days > 0),
  reason text,
  document_path text,
  status text not null default 'SUBMITTED' check (status in ('SUBMITTED','APPROVED','REJECTED','CANCELLED')),
  is_paid boolean not null default true,
  approved_by uuid references public.user_profiles(id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  check (end_date >= start_date)
);

create table if not exists public.leave_balances (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id),
  leave_type_id uuid not null references public.leave_types(id),
  entitlement_year integer not null,
  entitled_days numeric(5,2) not null default 0,
  used_days numeric(5,2) not null default 0,
  unique (employee_id, leave_type_id, entitlement_year)
);

create table if not exists public.overtime_records (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id),
  work_date date not null,
  start_at timestamptz not null,
  end_at timestamptz not null,
  approved_minutes integer not null default 0,
  status text not null default 'SUBMITTED' check (status in ('SUBMITTED','APPROVED','REJECTED','PAID')),
  approved_by uuid references public.user_profiles(id),
  approved_at timestamptz,
  notes text,
  check (end_at > start_at)
);

create table if not exists public.employee_compensation (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id),
  pay_type text not null check (pay_type in ('DAILY','MONTHLY')),
  daily_rate numeric(14,2),
  monthly_salary numeric(14,2),
  effective_from date not null,
  effective_to date,
  created_at timestamptz not null default now(),
  check (
    (pay_type = 'DAILY' and daily_rate is not null and monthly_salary is null)
    or
    (pay_type = 'MONTHLY' and monthly_salary is not null and daily_rate is null)
  ),
  check (effective_to is null or effective_to >= effective_from)
);

create table if not exists public.salary_components (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  component_type text not null check (component_type in ('EARNING','DEDUCTION')),
  calculation_method text not null default 'FIXED' check (calculation_method in ('FIXED','PERCENTAGE','FORMULA')),
  is_taxable boolean not null default false,
  is_active boolean not null default true
);

create table if not exists public.employee_salary_components (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id),
  salary_component_id uuid not null references public.salary_components(id),
  amount numeric(14,2) not null default 0,
  effective_from date not null,
  effective_to date,
  created_at timestamptz not null default now()
);

create table if not exists public.payroll_periods (
  id uuid primary key default gen_random_uuid(),
  period_code text not null unique,
  period_label text not null,
  start_date date not null,
  end_date date not null,
  payment_date date not null,
  status text not null default 'OPEN' check (status in ('OPEN','PROCESSING','REVIEWED','APPROVED','PAID','CLOSED')),
  created_at timestamptz not null default now(),
  check (end_date >= start_date),
  check (payment_date > end_date)
);

create table if not exists public.payroll_runs (
  id uuid primary key default gen_random_uuid(),
  payroll_period_id uuid not null references public.payroll_periods(id),
  run_number integer not null default 1,
  status text not null default 'DRAFT' check (status in ('DRAFT','CALCULATED','REVIEWED','APPROVED','PAID','CLOSED')),
  processed_by uuid references public.user_profiles(id),
  processed_at timestamptz,
  approved_by uuid references public.user_profiles(id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (payroll_period_id, run_number)
);

create table if not exists public.payroll_details (
  id uuid primary key default gen_random_uuid(),
  payroll_run_id uuid not null references public.payroll_runs(id) on delete restrict,
  employee_id uuid not null references public.employees(id),
  pay_type_snapshot text not null check (pay_type_snapshot in ('DAILY','MONTHLY')),
  daily_rate_snapshot numeric(14,2),
  monthly_salary_snapshot numeric(14,2),
  payable_days numeric(6,2) not null default 0,
  approved_paid_leave_days numeric(6,2) not null default 0,
  sick_paid_days numeric(6,2) not null default 0,
  overtime_amount numeric(14,2) not null default 0,
  total_earnings numeric(14,2) not null default 0,
  total_deductions numeric(14,2) not null default 0,
  net_pay numeric(14,2) not null default 0,
  calculation_snapshot jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (payroll_run_id, employee_id)
);

create table if not exists public.payroll_line_items (
  id uuid primary key default gen_random_uuid(),
  payroll_detail_id uuid not null references public.payroll_details(id) on delete cascade,
  salary_component_id uuid references public.salary_components(id),
  description text not null,
  item_type text not null check (item_type in ('EARNING','DEDUCTION')),
  amount numeric(14,2) not null,
  source_reference text
);

create table if not exists public.payslips (
  id uuid primary key default gen_random_uuid(),
  payroll_detail_id uuid not null unique references public.payroll_details(id),
  storage_path text,
  generated_at timestamptz,
  published_at timestamptz
);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.user_profiles(id),
  action text not null,
  entity_table text not null,
  entity_id uuid,
  before_data jsonb,
  after_data jsonb,
  created_at timestamptz not null default now()
);

-- Enable RLS on all HR and payroll tables.
-- Policies are intentionally not opened broadly. Add role-scoped policies
-- before connecting the production frontend.
do $$
declare t text;
begin
  foreach t in array array[
    'departments','positions','employees','user_profiles','shifts','work_schedules',
    'attendance_imports','attendance_raw_logs','attendance_records','leave_types',
    'leave_requests','leave_balances','overtime_records','employee_compensation',
    'salary_components','employee_salary_components','payroll_periods','payroll_runs',
    'payroll_details','payroll_line_items','payslips','audit_logs'
  ] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- Important: create role-specific RLS policies and private Storage buckets
-- in a subsequent security migration before production use.
