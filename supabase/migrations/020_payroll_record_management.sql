-- HRM Payroll setup: explicit privileges for employee allowance rows and safe reference checks.
grant select, insert, update, delete on table public.employee_salary_components to authenticated;
grant select on table public.payroll_runs to authenticated;
grant select on table public.payroll_line_items to authenticated;

drop policy if exists "employee_salary_components_payroll_staff" on public.employee_salary_components;
create policy "employee_salary_components_payroll_staff" on public.employee_salary_components
for all to authenticated
using (public.is_payroll_staff())
with check (public.is_payroll_staff());
