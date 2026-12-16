-- Store the additional 10-minute short break separately from the main 50-minute rest.
alter table public.work_rule_settings
  add column if not exists short_break_minutes integer not null default 10
  check (short_break_minutes >= 0 and short_break_minutes <= 120);

alter table public.positions
  add column if not exists short_break_minutes integer not null default 10
  check (short_break_minutes >= 0 and short_break_minutes <= 120);

update public.work_rule_settings
set short_break_minutes = 10
where short_break_minutes is null;

update public.positions
set short_break_minutes = 10
where short_break_minutes is null;
