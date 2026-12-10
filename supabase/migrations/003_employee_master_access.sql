-- Employee master data: HR administrators can create, update and delete.
-- Employees can only read their own row. Do not grant public or anon access.
grant select, insert, update, delete on public.employees to authenticated;
grant select on public.departments, public.positions to authenticated;

drop policy if exists "employees_read_scoped" on public.employees;
create policy "employees_read_scoped" on public.employees
for select to authenticated
using (public.is_hr_admin() or id = public.current_employee_id());

drop policy if exists "employees_manage_hr" on public.employees;
create policy "employees_manage_hr" on public.employees
for all to authenticated
using (public.is_hr_admin()) with check (public.is_hr_admin());

-- HR administrators may manage reference departments and positions.
drop policy if exists "departments_read_authenticated" on public.departments;
create policy "departments_read_authenticated" on public.departments
for select to authenticated using (true);

drop policy if exists "departments_manage_hr" on public.departments;
create policy "departments_manage_hr" on public.departments
for all to authenticated using (public.is_hr_admin()) with check (public.is_hr_admin());

drop policy if exists "positions_read_authenticated" on public.positions;
create policy "positions_read_authenticated" on public.positions
for select to authenticated using (true);

drop policy if exists "positions_manage_hr" on public.positions;
create policy "positions_manage_hr" on public.positions
for all to authenticated using (public.is_hr_admin()) with check (public.is_hr_admin());
