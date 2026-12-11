-- Ensure payroll setup data can be read/managed only by active Super Admin and HRD.
grant select, insert, update, delete on table public.employee_salary_components to authenticated;
drop policy if exists "employee_salary_components_payroll_staff" on public.employee_salary_components;
create policy "employee_salary_components_payroll_staff" on public.employee_salary_components
for all to authenticated
using (public.is_payroll_staff())
with check (public.is_payroll_staff());
