-- Fingerprint-based overtime candidates are suggestions for HRD review only.
-- A unique source attendance record prevents duplicate candidates on repeated scans.
alter table public.overtime_records
  add column if not exists source_attendance_id uuid references public.attendance_records(id) on delete set null;

create unique index if not exists uq_overtime_source_attendance
  on public.overtime_records(source_attendance_id)
  where source_attendance_id is not null;

create index if not exists idx_overtime_records_employee_date
  on public.overtime_records(employee_id, work_date);
