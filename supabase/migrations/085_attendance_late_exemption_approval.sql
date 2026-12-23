-- Attendance late exemption requests and auditable HRD decisions.
-- Does not mutate attendance/fingerprint records or payroll amounts.
create table if not exists public.attendance_late_exemptions (
  id uuid primary key default gen_random_uuid(),
  attendance_record_id uuid not null references public.attendance_records(id) on delete restrict,
  employee_id uuid not null references public.employees(id) on delete restrict,
  reason_code text not null check (reason_code in (
    'FLAT_TIRE','VEHICLE_BREAKDOWN','ROAD_EMERGENCY',
    'TRANSPORT_DISRUPTION','FAMILY_EMERGENCY','OTHER'
  )),
  reason_detail text,
  status text not null default 'PENDING'
    check (status in ('PENDING','APPROVED','REJECTED')),
  submitted_by uuid not null references public.user_profiles(id),
  submitted_at timestamptz not null default now(),
  decided_by uuid references public.user_profiles(id),
  decided_at timestamptz,
  decision_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint attendance_late_exemptions_other_detail_chk
    check (reason_code <> 'OTHER' or nullif(btrim(reason_detail),'') is not null),
  constraint attendance_late_exemptions_decision_chk
    check (
      (status = 'PENDING' and decided_by is null and decided_at is null)
      or
      (status in ('APPROVED','REJECTED') and decided_by is not null and decided_at is not null)
    )
);

create unique index if not exists uq_attendance_late_exemptions_record
  on public.attendance_late_exemptions(attendance_record_id);

create index if not exists idx_attendance_late_exemptions_status
  on public.attendance_late_exemptions(status, submitted_at desc);

create table if not exists public.attendance_late_exemption_audit (
  id uuid primary key default gen_random_uuid(),
  exemption_id uuid not null references public.attendance_late_exemptions(id) on delete restrict,
  action text not null check (action in ('SUBMITTED','APPROVED','REJECTED')),
  actor_id uuid not null references public.user_profiles(id),
  actor_role text not null,
  note text,
  created_at timestamptz not null default now()
);

create or replace function public.submit_attendance_late_exemption(
  p_attendance_record_id uuid,
  p_reason_code text,
  p_reason_detail text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_user uuid := auth.uid();
  v_profile public.user_profiles%rowtype;
  v_attendance public.attendance_records%rowtype;
  v_employee_id uuid;
  v_id uuid;
begin
  if v_user is null then raise exception 'Sesi login berakhir.'; end if;
  select * into v_profile from public.user_profiles
    where id = v_user and is_active = true;
  if not found then raise exception 'Profil pengguna tidak aktif.'; end if;

  select * into v_attendance from public.attendance_records
    where id = p_attendance_record_id for update;
  if not found then raise exception 'Rekaman absensi tidak ditemukan.'; end if;
  if v_attendance.late_minutes <= 0 then
    raise exception 'Dispensasi hanya dapat diajukan untuk rekaman terlambat.';
  end if;
  if v_attendance.verification_status not in ('VERIFIED','LOCKED') then
    raise exception 'Absensi harus diverifikasi HRD sebelum dispensasi diajukan.';
  end if;
  if (v_attendance.check_in at time zone 'Asia/Jakarta')::time < time '09:00' then
    raise exception 'Dispensasi ini hanya untuk potensi potongan mulai pukul 09.00.';
  end if;

  if v_profile.role = 'EMPLOYEE' then
    if v_profile.employee_id is null or v_profile.employee_id <> v_attendance.employee_id then
      raise exception 'Karyawan hanya dapat mengajukan dispensasi untuk absensinya sendiri.';
    end if;
  elsif v_profile.role not in ('HRD','SUPER_ADMIN') then
    raise exception 'Role tidak berwenang mengajukan dispensasi.';
  end if;

  if p_reason_code not in ('FLAT_TIRE','VEHICLE_BREAKDOWN','ROAD_EMERGENCY',
    'TRANSPORT_DISRUPTION','FAMILY_EMERGENCY','OTHER') then
    raise exception 'Kategori alasan tidak valid.';
  end if;
  if p_reason_code = 'OTHER' and nullif(btrim(p_reason_detail),'') is null then
    raise exception 'Keterangan wajib diisi untuk alasan lainnya.';
  end if;

  insert into public.attendance_late_exemptions
    (attendance_record_id, employee_id, reason_code, reason_detail, submitted_by)
  values
    (v_attendance.id, v_attendance.employee_id, p_reason_code,
     nullif(btrim(p_reason_detail),''), v_user)
  returning id into v_id;

  insert into public.attendance_late_exemption_audit
    (exemption_id, action, actor_id, actor_role, note)
  values (v_id, 'SUBMITTED', v_user, v_profile.role, nullif(btrim(p_reason_detail),''));
  return v_id;
end;
$$;

create or replace function public.decide_attendance_late_exemption(
  p_exemption_id uuid,
  p_decision text,
  p_decision_note text default null
)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_user uuid := auth.uid();
  v_profile public.user_profiles%rowtype;
  v_exemption public.attendance_late_exemptions%rowtype;
begin
  if v_user is null then raise exception 'Sesi login berakhir.'; end if;
  select * into v_profile from public.user_profiles
    where id = v_user and is_active = true;
  if not found or v_profile.role not in ('HRD','SUPER_ADMIN') then
    raise exception 'Hanya HRD/SUPER_ADMIN dapat memutuskan dispensasi.';
  end if;
  if p_decision not in ('APPROVED','REJECTED') then
    raise exception 'Keputusan tidak valid.';
  end if;
  if p_decision_note is null or length(btrim(p_decision_note)) < 3 then
    raise exception 'Catatan keputusan HRD minimal 3 karakter.';
  end if;

  select * into v_exemption from public.attendance_late_exemptions
    where id = p_exemption_id for update;
  if not found then raise exception 'Pengajuan dispensasi tidak ditemukan.'; end if;
  if v_exemption.status <> 'PENDING' then
    raise exception 'Pengajuan ini sudah diputuskan.';
  end if;
  if v_exemption.submitted_by = v_user then
    raise exception 'Pengaju tidak dapat menyetujui atau menolak pengajuan sendiri.';
  end if;

  update public.attendance_late_exemptions
    set status = p_decision, decided_by = v_user,
        decided_at = now(), decision_note = btrim(p_decision_note),
        updated_at = now()
    where id = p_exemption_id;

  insert into public.attendance_late_exemption_audit
    (exemption_id, action, actor_id, actor_role, note)
  values (p_exemption_id, p_decision, v_user, v_profile.role, btrim(p_decision_note));
end;
$$;

alter table public.attendance_late_exemptions enable row level security;
alter table public.attendance_late_exemption_audit enable row level security;

drop policy if exists attendance_late_exemptions_read_policy on public.attendance_late_exemptions;
create policy attendance_late_exemptions_read_policy
on public.attendance_late_exemptions for select to authenticated
using (
  exists(select 1 from public.user_profiles p where p.id=auth.uid()
    and p.is_active=true and p.role in ('HRD','SUPER_ADMIN'))
  or exists(select 1 from public.user_profiles p where p.id=auth.uid()
    and p.is_active=true and p.role='EMPLOYEE' and p.employee_id=attendance_late_exemptions.employee_id)
);

drop policy if exists attendance_late_exemption_audit_read_policy on public.attendance_late_exemption_audit;
create policy attendance_late_exemption_audit_read_policy
on public.attendance_late_exemption_audit for select to authenticated
using (
  exists(select 1 from public.user_profiles p where p.id=auth.uid()
    and p.is_active=true and p.role in ('HRD','SUPER_ADMIN'))
  or exists(
    select 1 from public.attendance_late_exemptions x
    join public.user_profiles p on p.employee_id=x.employee_id
    where x.id=attendance_late_exemption_audit.exemption_id
      and p.id=auth.uid() and p.is_active=true
  )
);

revoke all on function public.submit_attendance_late_exemption(uuid,text,text) from public;
revoke all on function public.decide_attendance_late_exemption(uuid,text,text) from public;
grant execute on function public.submit_attendance_late_exemption(uuid,text,text) to authenticated;
grant execute on function public.decide_attendance_late_exemption(uuid,text,text) to authenticated;

comment on table public.attendance_late_exemptions is
  'Request and HRD decision for late attendance exemption. Does not mutate attendance or payroll.';
