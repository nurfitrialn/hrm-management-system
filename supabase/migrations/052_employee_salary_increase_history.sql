-- Salary increase history: preserve every salary revision and its reason.
create table if not exists public.employee_salary_history (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete restrict,
  compensation_id uuid references public.employee_compensation(id) on delete set null,
  previous_pay_type text check (previous_pay_type in ('DAILY','MONTHLY')),
  previous_amount numeric(14,2),
  new_pay_type text not null check (new_pay_type in ('DAILY','MONTHLY')),
  new_amount numeric(14,2) not null check (new_amount > 0),
  effective_from date not null,
  change_type text not null default 'INCREASE' check (change_type in ('INCREASE','ADJUSTMENT','INITIAL')),
  reason text not null,
  notes text,
  recorded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (
    (previous_pay_type is null and previous_amount is null)
    or (previous_pay_type is not null and previous_amount is not null)
  )
);

create index if not exists employee_salary_history_employee_date_idx
  on public.employee_salary_history(employee_id, effective_from desc, created_at desc);

alter table public.employee_salary_history enable row level security;

drop policy if exists employee_salary_history_payroll_staff on public.employee_salary_history;
create policy employee_salary_history_payroll_staff
on public.employee_salary_history
for all to authenticated
using (public.is_payroll_staff())
with check (public.is_payroll_staff());

grant select, insert, update, delete on public.employee_salary_history to authenticated;
