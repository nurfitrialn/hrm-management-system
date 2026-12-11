-- HRM Payroll setup access. Payroll data is restricted to active SUPER_ADMIN and HRD by RLS.
grant select, insert, update, delete on table public.payroll_periods to authenticated;
grant select, insert, update, delete on table public.employee_compensation to authenticated;
grant select, insert, update, delete on table public.salary_components to authenticated;
grant select on table public.employees to authenticated;

drop policy if exists "payroll_periods_payroll_staff" on public.payroll_periods;
create policy "payroll_periods_payroll_staff" on public.payroll_periods
for all to authenticated
using (public.is_payroll_staff())
with check (public.is_payroll_staff());

drop policy if exists "compensation_payroll_staff" on public.employee_compensation;
create policy "compensation_payroll_staff" on public.employee_compensation
for all to authenticated
using (public.is_payroll_staff())
with check (public.is_payroll_staff());

drop policy if exists "salary_components_payroll_staff" on public.salary_components;
create policy "salary_components_payroll_staff" on public.salary_components
for all to authenticated
using (public.is_payroll_staff())
with check (public.is_payroll_staff());
