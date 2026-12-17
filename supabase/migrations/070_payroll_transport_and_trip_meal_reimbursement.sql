-- Payroll restructuring: transport allowance and trip-based meal reimbursement.
-- Existing salary components and historical employee assignments are preserved.

insert into public.salary_components
  (code, name, component_type, calculation_method, is_taxable, is_active)
values
  ('TUNJ_MAKAN_DINAS', 'Penggantian Uang Makan Dinas Luar', 'EARNING', 'FIXED', false, true)
on conflict (code) do update
set name = excluded.name,
    component_type = excluded.component_type,
    calculation_method = excluded.calculation_method,
    is_active = true;

create table if not exists public.payroll_meal_reimbursements (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete restrict,
  trip_date date not null,
  destination text not null check (length(btrim(destination)) > 0),
  trip_description text,
  amount numeric(14,2) not null check (amount > 0),
  receipt_path text not null,
  status text not null default 'PENDING'
    check (status in ('PENDING','APPROVED','REJECTED','PAID')),
  payroll_component_id uuid references public.employee_salary_components(id) on delete restrict,
  submitted_by uuid not null references auth.users(id) on delete restrict,
  submitted_at timestamptz not null default now(),
  reviewed_by uuid references auth.users(id) on delete restrict,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status in ('PENDING','REJECTED') and payroll_component_id is null)
      or (status in ('APPROVED','PAID') and payroll_component_id is not null))
);

create index if not exists payroll_meal_reimbursements_employee_trip_idx
  on public.payroll_meal_reimbursements(employee_id, trip_date desc);
create index if not exists payroll_meal_reimbursements_status_trip_idx
  on public.payroll_meal_reimbursements(status, trip_date desc);

alter table public.payroll_meal_reimbursements enable row level security;

drop policy if exists payroll_meal_reimbursements_read_staff
  on public.payroll_meal_reimbursements;
create policy payroll_meal_reimbursements_read_staff
  on public.payroll_meal_reimbursements
  for select to authenticated
  using (public.is_payroll_staff());

drop policy if exists payroll_meal_reimbursements_insert_staff
  on public.payroll_meal_reimbursements;
create policy payroll_meal_reimbursements_insert_staff
  on public.payroll_meal_reimbursements
  for insert to authenticated
  with check (
    public.is_payroll_staff()
    and submitted_by = auth.uid()
    and status = 'PENDING'
    and payroll_component_id is null
  );

drop policy if exists payroll_meal_reimbursements_update_staff
  on public.payroll_meal_reimbursements;
create policy payroll_meal_reimbursements_update_staff
  on public.payroll_meal_reimbursements
  for update to authenticated
  using (public.is_payroll_staff())
  with check (public.is_payroll_staff());

grant select, insert, update on public.payroll_meal_reimbursements to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('payroll-meal-receipts', 'payroll-meal-receipts', false, 10485760,
        array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do update
set public = false,
    file_size_limit = 10485760,
    allowed_mime_types = array['image/jpeg','image/png','image/webp','application/pdf'];

drop policy if exists payroll_meal_receipts_read_staff on storage.objects;
create policy payroll_meal_receipts_read_staff
  on storage.objects for select to authenticated
  using (bucket_id = 'payroll-meal-receipts' and public.is_payroll_staff());

drop policy if exists payroll_meal_receipts_insert_staff on storage.objects;
create policy payroll_meal_receipts_insert_staff
  on storage.objects for insert to authenticated
  with check (bucket_id = 'payroll-meal-receipts' and public.is_payroll_staff());

drop policy if exists payroll_meal_receipts_update_staff on storage.objects;
create policy payroll_meal_receipts_update_staff
  on storage.objects for update to authenticated
  using (bucket_id = 'payroll-meal-receipts' and public.is_payroll_staff())
  with check (bucket_id = 'payroll-meal-receipts' and public.is_payroll_staff());

comment on table public.payroll_meal_reimbursements is
  'One-time meal reimbursement for official business trips; paid against a receipt and added to payroll only after HR approval.';
