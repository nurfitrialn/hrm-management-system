-- Employee contract history and renewal tracking.
-- Contract dates are stored separately from employment status; renewal preserves prior terms.
create table if not exists public.employee_contracts (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete restrict,
  contract_number text,
  contract_type text not null default 'PKWT' check (contract_type in ('PKWT','PKWTT','PROBATION','OTHER')),
  start_date date not null,
  end_date date,
  notes text,
  document_path text,
  status text not null default 'ACTIVE' check (status in ('ACTIVE','SUPERSEDED','ENDED','CANCELLED')),
  created_by uuid references public.user_profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date is null or end_date >= start_date)
);

create index if not exists idx_employee_contracts_employee_dates
  on public.employee_contracts(employee_id, start_date desc, end_date);
create index if not exists idx_employee_contracts_active_end
  on public.employee_contracts(status, end_date);

alter table public.employee_contracts enable row level security;
grant select, insert, update on table public.employee_contracts to authenticated;

drop policy if exists employee_contracts_read_hr on public.employee_contracts;
create policy employee_contracts_read_hr
on public.employee_contracts for select to authenticated
using (public.is_hr_admin());

drop policy if exists employee_contracts_manage_hr on public.employee_contracts;
create policy employee_contracts_manage_hr
on public.employee_contracts for all to authenticated
using (public.is_hr_admin())
with check (public.is_hr_admin());

comment on table public.employee_contracts is
'Contract terms and renewal history for employees. Each renewal creates a new row and keeps previous rows as superseded history.';
