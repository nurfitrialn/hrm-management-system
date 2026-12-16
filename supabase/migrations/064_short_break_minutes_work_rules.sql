-- Add the additional short-break setting used by the Work Rules & Shift screen.
-- Keep existing records compatible and default the additional break to 10 minutes.
alter table public.work_rule_settings
  add column if not exists short_break_minutes integer not null default 10
  check (short_break_minutes between 0 and 120);

alter table public.positions
  add column if not exists short_break_minutes integer not null default 10
  check (short_break_minutes between 0 and 120);

comment on column public.work_rule_settings.short_break_minutes is
  'Additional short break minutes per workday, separate from the main break.';
comment on column public.positions.short_break_minutes is
  'Position override for additional short break minutes per workday.';
