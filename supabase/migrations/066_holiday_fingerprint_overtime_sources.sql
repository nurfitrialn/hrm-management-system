-- Direct, auditable source references for overtime detected on DAY_OFF/HOLIDAY.
-- Additive only: existing rows remain MANUAL and retain source_attendance_id.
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

-- A schedule produces a single holiday overtime record, including NEEDS_REVIEW.
create unique index if not exists uq_overtime_holiday_schedule_source
  on public.overtime_records(source_work_schedule_id)
  where source_type = 'HOLIDAY_FINGERPRINT'
    and source_work_schedule_id is not null;
create index if not exists idx_overtime_source_type_date
  on public.overtime_records(source_type, work_date);
create index if not exists idx_overtime_source_fingerprint_in
  on public.overtime_records(source_fingerprint_in_log_id)
  where source_fingerprint_in_log_id is not null;
create index if not exists idx_overtime_source_fingerprint_out
  on public.overtime_records(source_fingerprint_out_log_id)
  where source_fingerprint_out_log_id is not null;

comment on column public.overtime_records.source_type is
  'MANUAL, ATTENDANCE_FINGERPRINT, or HOLIDAY_FINGERPRINT.';
comment on column public.overtime_records.source_work_schedule_id is
  'Employee schedule that generated this overtime record.';
