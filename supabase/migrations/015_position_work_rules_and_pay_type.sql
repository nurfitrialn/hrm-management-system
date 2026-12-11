-- Position-specific work rules and default payroll type for PT APP.
-- Employee payroll type remains stored per employee; this field is the default for new employee records.
alter table public.positions
  add column if not exists workdays_per_week integer not null default 5
    check (workdays_per_week in (5,6)),
  add column if not exists effective_minutes_per_day integer not null default 490
    check (effective_minutes_per_day > 0),
  add column if not exists saturday_effective_minutes integer not null default 0
    check (saturday_effective_minutes >= 0),
  add column if not exists break_minutes integer not null default 50
    check (break_minutes >= 0),
  add column if not exists default_employment_type text not null default 'MONTHLY'
    check (default_employment_type in ('DAILY','MONTHLY'));

-- General defaults follow the agreed group rules.
update public.positions
set workdays_per_week = case when employee_group in ('OPERATOR','LEADER') then 6 else 5 end,
    effective_minutes_per_day = case when employee_group in ('OPERATOR','LEADER') then 430 else 490 end,
    saturday_effective_minutes = case when employee_group in ('OPERATOR','LEADER') then 300 else 0 end,
    break_minutes = 50,
    default_employment_type = case when employee_group in ('OPERATOR','LEADER') then 'DAILY' else 'MONTHLY' end;

-- Position-specific exceptions confirmed for PT APP.
update public.positions
set workdays_per_week=6,
    effective_minutes_per_day=430,
    saturday_effective_minutes=300,
    break_minutes=50,
    default_employment_type='DAILY'
where lower(trim(name)) in ('ppic','forman');

update public.positions
set workdays_per_week=6,
    effective_minutes_per_day=430,
    saturday_effective_minutes=300,
    break_minutes=50,
    default_employment_type='MONTHLY'
where lower(trim(name))='qc';

-- QC follows a six-day attendance profile despite monthly payroll.
comment on column public.positions.workdays_per_week is 'Scheduled working days per week for attendance calculation.';
comment on column public.positions.effective_minutes_per_day is 'Effective work minutes Monday-Friday.';
comment on column public.positions.saturday_effective_minutes is 'Effective work minutes on Saturday; zero means Saturday off.';
comment on column public.positions.break_minutes is 'Break minutes deducted from elapsed fingerprint duration.';
comment on column public.positions.default_employment_type is 'Default payroll frequency for newly assigned employees.';
