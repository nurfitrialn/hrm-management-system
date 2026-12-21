-- PR 5: Persist HRD review decisions for fingerprint-based OFF suggestions.
-- A missing scan is never an automatic DAY_OFF; only an HRD/SUPER_ADMIN action changes work_schedules.
create table if not exists public.fingerprint_off_day_reviews (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete restrict,
  work_date date not null,
  status text not null check (status in ('APPROVED', 'REJECTED')),
  detected_log_count integer not null default 0 check (detected_log_count >= 0),
  source_from date not null,
  source_to date not null,
  review_note text,
  reviewed_by uuid references public.user_profiles(id) on delete set null,
  reviewed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint fingerprint_off_day_reviews_employee_date_unique unique (employee_id, work_date),
  constraint fingerprint_off_day_reviews_range_check check (source_to >= source_from)
);

create index if not exists idx_fingerprint_off_day_reviews_date_status
  on public.fingerprint_off_day_reviews(work_date, status);

alter table public.fingerprint_off_day_reviews enable row level security;

drop policy if exists fingerprint_off_day_reviews_hr_select on public.fingerprint_off_day_reviews;
create policy fingerprint_off_day_reviews_hr_select
  on public.fingerprint_off_day_reviews
  for select to authenticated
  using (public.is_hr_admin());

drop policy if exists fingerprint_off_day_reviews_hr_insert on public.fingerprint_off_day_reviews;
create policy fingerprint_off_day_reviews_hr_insert
  on public.fingerprint_off_day_reviews
  for insert to authenticated
  with check (public.is_hr_admin() and reviewed_by = auth.uid());

drop policy if exists fingerprint_off_day_reviews_hr_update on public.fingerprint_off_day_reviews;
create policy fingerprint_off_day_reviews_hr_update
  on public.fingerprint_off_day_reviews
  for update to authenticated
  using (public.is_hr_admin())
  with check (public.is_hr_admin());
