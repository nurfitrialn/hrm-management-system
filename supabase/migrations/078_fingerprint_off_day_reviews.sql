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
grant select, insert, update on public.fingerprint_off_day_reviews to authenticated;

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

-- Apply a single HRD decision atomically. Approval converts the existing scheduled
-- date to DAY_OFF; rejection only records the HRD decision.
create or replace function public.review_fingerprint_off_day(
  p_employee_id uuid,
  p_work_date date,
  p_decision text,
  p_source_from date,
  p_source_to date,
  p_review_note text,
  p_detected_log_count integer default 0
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_schedule_id uuid;
  v_review_id uuid;
  v_status text;
  v_employee_npk text;
begin
  if v_user is null or not public.is_hr_admin() then
    raise exception 'Hanya HRD dan SUPER_ADMIN yang dapat memutuskan kandidat OFF.';
  end if;
  if p_decision not in ('APPROVED', 'REJECTED') then
    raise exception 'Keputusan tidak valid.';
  end if;
  if p_source_to < p_source_from or p_work_date < p_source_from or p_work_date > p_source_to then
    raise exception 'Rentang deteksi tidak valid.';
  end if;
  if nullif(trim(p_review_note), '') is null then
    raise exception 'Catatan pemeriksaan HRD wajib diisi.';
  end if;

  select ws.id, ws.schedule_status into v_schedule_id, v_status
  from public.work_schedules ws
  where ws.employee_id = p_employee_id and ws.work_date = p_work_date
  for update;

  if v_schedule_id is null or v_status <> 'SCHEDULED' then
    raise exception 'Jadwal berubah. Kandidat hanya dapat diproses jika jadwal saat ini SCHEDULED.';
  end if;

  select e.npk into v_employee_npk from public.employees e where e.id = p_employee_id;

  if p_decision = 'APPROVED' then
    if exists (
      select 1
      from public.attendance_raw_logs l
      join public.fingerprint_employee_mappings m
        on m.source_device = 'SOLUTION'
       and m.device_user_id = coalesce(nullif(trim(l.device_user_id), ''), nullif(trim(l.raw_payload->>'no_id'), ''))
       and m.employee_id = p_employee_id
       and m.effective_from <= (l.scan_at at time zone 'Asia/Jakarta')::date
       and (m.effective_to is null or m.effective_to >= (l.scan_at at time zone 'Asia/Jakarta')::date)
      where (l.scan_at at time zone 'Asia/Jakarta')::date = p_work_date
        and (l.npk is null or trim(l.npk) = trim(v_employee_npk))
    ) then
      raise exception 'Fingerprint ditemukan untuk karyawan pada tanggal ini. Jalankan deteksi ulang.';
    end if;

    update public.work_schedules
       set schedule_status = 'DAY_OFF',
           shift_id = null,
           notes = concat_ws(' — ', nullif(notes, ''), 'OFF disetujui HRD: ' || trim(p_review_note))
     where id = v_schedule_id and schedule_status = 'SCHEDULED';
  end if;

  insert into public.fingerprint_off_day_reviews (
    employee_id, work_date, status, detected_log_count,
    source_from, source_to, review_note, reviewed_by, reviewed_at, updated_at
  ) values (
    p_employee_id, p_work_date, p_decision, greatest(coalesce(p_detected_log_count, 0), 0),
    p_source_from, p_source_to, trim(p_review_note), v_user, now(), now()
  )
  on conflict (employee_id, work_date) do update set
    status = excluded.status,
    detected_log_count = excluded.detected_log_count,
    source_from = excluded.source_from,
    source_to = excluded.source_to,
    review_note = excluded.review_note,
    reviewed_by = excluded.reviewed_by,
    reviewed_at = now(),
    updated_at = now()
  returning id into v_review_id;

  return v_review_id;
end;
$$;

revoke all on function public.review_fingerprint_off_day(uuid, date, text, date, date, text, integer) from public;
grant execute on function public.review_fingerprint_off_day(uuid, date, text, date, date, text, integer) to authenticated;
