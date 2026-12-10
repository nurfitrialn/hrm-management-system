-- Attendance daily module: authenticated HRM users can read and maintain attendance data.
-- Row-level security remains limited to SUPER_ADMIN and HRD via is_hr_admin().
grant select, insert, update, delete on public.attendance_records to authenticated;
grant select on public.employees, public.departments, public.positions, public.work_schedules, public.shifts to authenticated;
grant select, insert, update on public.attendance_imports to authenticated;
grant select, insert on public.attendance_raw_logs to authenticated;

drop policy if exists "attendance_read_scoped" on public.attendance_records;
create policy "attendance_read_scoped" on public.attendance_records
for select to authenticated using (public.is_hr_admin());

drop policy if exists "attendance_manage_hr" on public.attendance_records;
create policy "attendance_manage_hr" on public.attendance_records
for all to authenticated using (public.is_hr_admin()) with check (public.is_hr_admin());
