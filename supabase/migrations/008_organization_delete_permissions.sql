-- Allow Super Admin and HRD to permanently delete unused organization master records.
-- Foreign-key references from employees may still prevent deletion, as intended.
grant delete on public.departments, public.positions to authenticated;

drop policy if exists "departments_manage_hr" on public.departments;
create policy "departments_manage_hr" on public.departments
for all to authenticated
using (public.is_hr_admin()) with check (public.is_hr_admin());

drop policy if exists "positions_manage_hr" on public.positions;
create policy "positions_manage_hr" on public.positions
for all to authenticated
using (public.is_hr_admin()) with check (public.is_hr_admin());
