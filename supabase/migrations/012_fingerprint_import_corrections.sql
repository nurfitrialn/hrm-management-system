-- Fingerprint import matching and correction audit trail.
create table if not exists public.attendance_import_corrections (
  id uuid primary key default gen_random_uuid(),
  import_id uuid not null references public.attendance_imports(id) on delete cascade,
  source_line integer not null,
  source_name text not null,
  source_department text,
  matched_employee_id uuid references public.employees(id),
  matched_npk text,
  status text not null check (status in ('MATCHED','REVIEW','UNMATCHED')),
  correction_note text,
  corrected_by uuid references public.user_profiles(id),
  corrected_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (import_id, source_line)
);
create index if not exists idx_attendance_import_corrections_import on public.attendance_import_corrections(import_id);
alter table public.attendance_import_corrections enable row level security;
grant select, insert on public.attendance_import_corrections to authenticated;
drop policy if exists "attendance_import_corrections_hr_only" on public.attendance_import_corrections;
create policy "attendance_import_corrections_hr_only" on public.attendance_import_corrections
for all to authenticated using (public.is_hr_admin()) with check (public.is_hr_admin());
