-- Holiday fingerprint overtime candidates are linked directly to the raw scans
-- and the employee's schedule. They do not require attendance_records.
-- Existing overtime rows remain MANUAL and historical rows are not rewritten.
alter table public.overtime_records
  add column if not exists source_type text not null default 'MANUAL',
  add column if not exists source_work_schedule_id uuid
    references public.work_schedules(id) on delete restrict,
  add column if not exists source_fingerprint_in_log_id uuid
    references public.attendance_raw_logs(id) on delete restrict,
  add column if not exists source_fingerprint_out_log_id uuid
    references public.attendance_raw_logs(id) on delete restrict;

alter table public.overtime_records
  drop constraint if exists overtime_records_source_type_check;

alter table public.overtime_records
  add constraint overtime_records_source_type_check
  check (source_type in ('MANUAL','ATTENDANCE_FINGERPRINT','HOLIDAY_FINGERPRINT'));

-- A holiday schedule can produce at most one fingerprint overtime request.
-- Re-imports or repeated candidate submissions therefore cannot duplicate it.
create unique index if not exists uq_overtime_holiday_schedule_source
  on public.overtime_records(source_work_schedule_id)
  where source_type = 'HOLIDAY_FINGERPRINT'
    and source_work_schedule_id is not null;

create index if not exists idx_overtime_holiday_source_type_date
  on public.overtime_records(source_type, work_date);

create index if not exists idx_overtime_holiday_raw_in
  on public.overtime_records(source_fingerprint_in_log_id)
  where source_fingerprint_in_log_id is not null;

create index if not exists idx_overtime_holiday_raw_out
  on public.overtime_records(source_fingerprint_out_log_id)
  where source_fingerprint_out_log_id is not null;

comment on column public.overtime_records.source_type is
  'Origin of overtime: MANUAL, ATTENDANCE_FINGERPRINT, or HOLIDAY_FINGERPRINT.';
comment on column public.overtime_records.source_work_schedule_id is
  'Schedule that generated the overtime candidate; holiday candidates link DAY_OFF or HOLIDAY schedules directly.';
