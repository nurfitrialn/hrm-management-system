-- Work rules by employee group and automatic-shift settings.
-- No per-employee schedule is required for fingerprint-based attendance.
create table if not exists public.work_rule_settings (
  employee_group text primary key check (employee_group in ('OPERATOR','LEADER','MANAGEMENT')),
  workdays_per_week integer not null check (workdays_per_week between 1 and 7),
  effective_minutes_per_day integer not null check (effective_minutes_per_day > 0),
  saturday_effective_minutes integer not null default 0 check (saturday_effective_minutes >= 0),
  break_minutes integer not null default 50 check (break_minutes >= 0),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.user_profiles(id)
);

-- Standard weekdays are 07:10 effective for Non-Management and 08:10 for Management.
-- Saturday is 05:00 effective for Operator and Leader; Management does not work Saturday.
insert into public.work_rule_settings(employee_group,workdays_per_week,effective_minutes_per_day,saturday_effective_minutes,break_minutes)
values
 ('OPERATOR',6,430,300,50),
 ('LEADER',6,430,300,50),
 ('MANAGEMENT',5,490,0,50)
on conflict (employee_group) do update
set workdays_per_week=excluded.workdays_per_week,
    effective_minutes_per_day=excluded.effective_minutes_per_day,
    saturday_effective_minutes=excluded.saturday_effective_minutes,
    break_minutes=excluded.break_minutes,
    updated_at=now();

alter table public.attendance_records
  alter column work_schedule_id drop not null;

alter table public.work_rule_settings enable row level security;
grant select, insert, update on public.work_rule_settings to authenticated;
drop policy if exists "work_rule_settings_read_authenticated" on public.work_rule_settings;
create policy "work_rule_settings_read_authenticated"
on public.work_rule_settings for select to authenticated using (true);
drop policy if exists "work_rule_settings_manage_hr" on public.work_rule_settings;
create policy "work_rule_settings_manage_hr"
on public.work_rule_settings for all to authenticated
using (public.is_hr_admin()) with check (public.is_hr_admin());

create index if not exists idx_attendance_raw_scan_at on public.attendance_raw_logs(scan_at);
