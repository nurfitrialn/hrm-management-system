-- Structured one-time/recurring payroll deductions.
-- Kept separate from recurring salary components to preserve reason and period references.
create table if not exists public.payroll_other_deductions (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete restrict,
  salary_component_id uuid not null references public.salary_components(id) on delete restrict,
  amount numeric(14,2) not null check (amount > 0),
  effective_from date not null,
  effective_to date,
  note text,
  created_by uuid references public.user_profiles(id),
  created_at timestamptz not null default now(),
  check (effective_to is null or effective_to >= effective_from)
);

create index if not exists idx_payroll_other_deductions_employee_dates
  on public.payroll_other_deductions(employee_id,effective_from,effective_to);

alter table public.payroll_other_deductions enable row level security;
drop policy if exists payroll_other_deductions_staff on public.payroll_other_deductions;
create policy payroll_other_deductions_staff on public.payroll_other_deductions
for all to authenticated
using (public.is_payroll_staff())
with check (public.is_payroll_staff());

grant select,insert,update,delete on public.payroll_other_deductions to authenticated;
