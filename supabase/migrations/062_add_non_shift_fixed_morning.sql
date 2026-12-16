-- Add a fixed morning shift for employees who do not rotate between shifts.
-- Non Shift follows the same morning hours as Shift 1, but has its own code
-- so the employee's schedule remains explicitly fixed and is not part of S1/S2 rotation.
insert into public.shifts (
  shift_code,
  shift_name,
  start_time,
  end_time,
  break_minutes,
  is_overnight,
  is_active
)
values (
  'NS',
  'Non Shift',
  '08:00',
  '16:00',
  50,
  false,
  true
)
on conflict (shift_code) do update
set
  shift_name = excluded.shift_name,
  start_time = excluded.start_time,
  end_time = excluded.end_time,
  break_minutes = excluded.break_minutes,
  is_overnight = excluded.is_overnight,
  is_active = true;
