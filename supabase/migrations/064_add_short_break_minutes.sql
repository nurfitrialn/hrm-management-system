-- Add the additional 10-minute break to work rules and position overrides.
-- Existing main break remains 50 minutes; the additional break is stored separately.
alter table public.work_rule_settings
  add column if not exists short_break_minutes integer not null default 10
  check (short_break_minutes between 0 and 120);

alter table public.positions
  add column if not exists short_break_minutes integer not null default 10
  check (short_break_minutes between 0 and 120);

update public.work_rule_settings
set short_break_minutes = 10
where short_break_minutes is null;

update public.positions
set short_break_minutes = 10
where short_break_minutes is null;
