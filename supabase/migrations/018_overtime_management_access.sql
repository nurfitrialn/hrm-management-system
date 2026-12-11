-- HRM: explicit table privileges for manual overtime administration.
grant select, insert, update, delete on table public.overtime_records to authenticated;
grant select on table public.employees to authenticated;

-- Employee self-service is disabled in this HRM workflow; HRD/Super Admin maintain records.
drop policy if exists "overtime_submit_self" on public.overtime_records;
drop policy if exists "overtime_read_scoped" on public.overtime_records;
drop policy if exists "overtime_manage_hr" on public.overtime_records;

create policy "overtime_read_hr_only" on public.overtime_records
for select to authenticated
using (public.is_hr_admin());

create policy "overtime_manage_hr_only" on public.overtime_records
for all to authenticated
using (public.is_hr_admin())
with check (public.is_hr_admin());
