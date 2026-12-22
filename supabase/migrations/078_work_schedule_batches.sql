-- Work schedule batch history. Uses work_schedules as the single source of truth.
-- Existing rows remain valid and may have a NULL batch_id (legacy schedules).

create table if not exists public.work_schedule_batches (
  id uuid primary key default gen_random_uuid(),
  batch_code text not null unique,
  department_id uuid null references public.departments(id) on delete set null,
  location_label text,
  position_id uuid null references public.positions(id) on delete set null,
  start_date date not null,
  end_date date not null,
  schedule_pattern text,
  total_employees integer not null default 0 check (total_employees >= 0),
  total_created integer not null default 0 check (total_created >= 0),
  total_skipped integer not null default 0 check (total_skipped >= 0),
  status text not null default 'ACTIVE' check (status in ('ACTIVE','REVISED','CANCELLED')),
  created_by uuid references public.user_profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  cancelled_by uuid references public.user_profiles(id) on delete set null,
  cancelled_at timestamptz,
  cancellation_reason text,
  constraint work_schedule_batches_date_check check (end_date >= start_date),
  constraint work_schedule_batches_cancel_check check (
    (status = 'CANCELLED' and cancelled_at is not null and cancellation_reason is not null)
    or status <> 'CANCELLED'
  )
);

alter table public.work_schedules
  add column if not exists batch_id uuid null references public.work_schedule_batches(id) on delete set null;

create index if not exists idx_work_schedule_batches_period on public.work_schedule_batches(start_date,end_date);
create index if not exists idx_work_schedule_batches_status on public.work_schedule_batches(status,created_at desc);
create index if not exists idx_work_schedules_batch_id on public.work_schedules(batch_id,work_date);

alter table public.work_schedule_batches enable row level security;
drop policy if exists work_schedule_batches_hr_select on public.work_schedule_batches;
create policy work_schedule_batches_hr_select on public.work_schedule_batches
  for select to authenticated using (public.is_hr_admin());
drop policy if exists work_schedule_batches_hr_insert on public.work_schedule_batches;
create policy work_schedule_batches_hr_insert on public.work_schedule_batches
  for insert to authenticated with check (public.is_hr_admin());
drop policy if exists work_schedule_batches_hr_update on public.work_schedule_batches;
create policy work_schedule_batches_hr_update on public.work_schedule_batches
  for update to authenticated using (public.is_hr_admin()) with check (public.is_hr_admin());

-- Backfill one historical batch per distinct legacy date range is intentionally
-- not attempted: old records do not retain a reliable creation-batch boundary.
