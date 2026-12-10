-- Shift & schedule module permissions and safe defaults.
grant select, insert, update, delete on public.work_schedules to authenticated;
grant select, insert, update, delete on public.shifts to authenticated;

-- Ensure the two agreed operational shifts exist without overwriting existing settings.
insert into public.shifts (shift_code, shift_name, start_time, end_time, break_minutes, is_overnight, is_active)
values
 ('S1','Shift 1','08:00','16:00',50,false,true),
 ('S2','Shift 2','16:00','00:00',50,true,true)
on conflict (shift_code) do nothing;

drop policy if exists "shifts_read_authenticated" on public.shifts;
create policy "shifts_read_authenticated" on public.shifts
for select to authenticated using (true);
drop policy if exists "shifts_manage_hr" on public.shifts;
create policy "shifts_manage_hr" on public.shifts
for all to authenticated using (public.is_hr_admin()) with check (public.is_hr_admin());

drop policy if exists "schedules_read_scoped" on public.work_schedules;
create policy "schedules_read_scoped" on public.work_schedules
for select to authenticated using (public.is_hr_admin());
drop policy if exists "schedules_manage_hr" on public.work_schedules;
create policy "schedules_manage_hr" on public.work_schedules
for all to authenticated using (public.is_hr_admin()) with check (public.is_hr_admin());
