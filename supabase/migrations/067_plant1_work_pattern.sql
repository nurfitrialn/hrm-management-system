-- Fixed Plant 1 schedule. Manual attendance and manual overtime remain HRD-controlled.
insert into public.shifts
  (shift_code,shift_name,start_time,end_time,break_minutes,is_overnight,is_active)
values
  ('PLANT1','Plant 1 - Shift Tetap','08:00','17:00',60,false,true)
on conflict (shift_code) do update
set shift_name=excluded.shift_name,start_time=excluded.start_time,
    end_time=excluded.end_time,break_minutes=excluded.break_minutes,
    is_overnight=false,is_active=true;
