-- Employee salary increase history for Payroll Management.
create table if not exists public.employee_salary_history (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete restrict,
  pay_type text not null check (pay_type in ('DAILY','MONTHLY')),
  old_amount numeric(14,2) not null default 0 check (old_amount >= 0),
  new_amount numeric(14,2) not null check (new_amount > 0),
  effective_from date not null,
  reason text,
  source text not null default 'MANUAL' check (source in ('MANUAL','IMPORT')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint employee_salary_history_increase check (new_amount > old_amount)
);

create index if not exists employee_salary_history_employee_date_idx
  on public.employee_salary_history (employee_id, effective_from desc);

alter table public.employee_salary_history enable row level security;

drop policy if exists employee_salary_history_select_hr on public.employee_salary_history;
create policy employee_salary_history_select_hr
on public.employee_salary_history for select to authenticated
using (
  exists (
    select 1 from public.user_profiles p
    where p.id = auth.uid()
      and p.is_active = true
      and p.role in ('SUPER_ADMIN','HRD')
  )
);

drop policy if exists employee_salary_history_insert_hr on public.employee_salary_history;
create policy employee_salary_history_insert_hr
on public.employee_salary_history for insert to authenticated
with check (
  created_by = auth.uid()
  and exists (
    select 1 from public.user_profiles p
    where p.id = auth.uid()
      and p.is_active = true
      and p.role in ('SUPER_ADMIN','HRD')
  )
);

grant select, insert on public.employee_salary_history to authenticated;
