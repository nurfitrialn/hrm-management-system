-- Saturday work hours: 5 effective hours for six-day groups; no Saturday work for management.
alter table public.work_rule_settings
  add column if not exists saturday_effective_minutes integer not null default 0
  check (saturday_effective_minutes between 0 and 1440);

update public.work_rule_settings
set saturday_effective_minutes = case
  when employee_group in ('OPERATOR','LEADER') then 300
  when employee_group = 'MANAGEMENT' then 0
  else saturday_effective_minutes
end,
updated_at = now();
