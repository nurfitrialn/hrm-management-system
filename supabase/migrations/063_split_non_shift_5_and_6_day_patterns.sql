-- Split fixed morning schedules by weekly work pattern.
-- NS6: 08:00-16:00, six-day pattern (Saturday 5 effective hours).
-- NS5: 08:00-17:00, Monday-Friday, Saturday/Sunday off.
insert into public.shifts (
  shift_code, shift_name, start_time, end_time, break_minutes, is_overnight, is_active
)
values
  ('NS6','Non Shift 6 Hari','08:00','16:00',50,false,true),
  ('NS5','Non Shift 5 Hari','08:00','17:00',50,false,true)
on conflict (shift_code) do update
set
  shift_name = excluded.shift_name,
  start_time = excluded.start_time,
  end_time = excluded.end_time,
  break_minutes = excluded.break_minutes,
  is_overnight = false,
  is_active = true;

-- Deactivate the earlier generic Non Shift code to avoid ambiguous selection.
update public.shifts
set is_active = false
where shift_code = 'NS';
