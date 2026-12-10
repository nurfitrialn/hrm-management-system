-- Grants required for importing Solution fingerprint logs.
-- RLS policy from migration 006 restricts these tables to SUPER_ADMIN and HRD.
grant select, insert, update on public.attendance_imports to authenticated;
grant select, insert on public.attendance_raw_logs to authenticated;

drop policy if exists "attendance_imports_hr_only" on public.attendance_imports;
create policy "attendance_imports_hr_only" on public.attendance_imports
for all to authenticated using (public.is_hr_admin()) with check (public.is_hr_admin());

drop policy if exists "attendance_raw_logs_hr_only" on public.attendance_raw_logs;
create policy "attendance_raw_logs_hr_only" on public.attendance_raw_logs
for all to authenticated using (public.is_hr_admin()) with check (public.is_hr_admin());
