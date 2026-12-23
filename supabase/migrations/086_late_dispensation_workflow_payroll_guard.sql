-- Harden attendance late dispensation workflow and make payroll period resolution explicit.
-- The migration intentionally does not invent or apply a monetary 1-hour deduction formula.

alter table public.attendance_late_exemptions
  add column if not exists attendance_date date,
  add column if not exists check_in_snapshot timestamptz,
  add column if not exists late_minutes_snapshot integer,
  add column if not exists payroll_period_id uuid references public.payroll_periods(id) on delete restrict,
  add column if not exists payroll_resolution_status text not null default 'NOT_RESOLVED';

update public.attendance_late_exemptions x
set attendance_date = a.attendance_date,
    check_in_snapshot = a.check_in,
    late_minutes_snapshot = a.late_minutes,
    payroll_period_id = (
      select p.id from public.payroll_periods p
      where a.attendance_date between p.start_date and p.end_date
      order by p.start_date desc limit 1
    )
from public.attendance_records a
where a.id = x.attendance_record_id
  and (x.attendance_date is null or x.check_in_snapshot is null or x.late_minutes_snapshot is null);

alter table public.attendance_late_exemptions
  alter column attendance_date set not null,
  alter column late_minutes_snapshot set not null;

alter table public.attendance_late_exemptions
  drop constraint if exists attendance_late_exemptions_payroll_resolution_status_check,
  add constraint attendance_late_exemptions_payroll_resolution_status_check
    check (payroll_resolution_status in (
      'NOT_RESOLVED','PENDING_HRD','EXEMPTED','DEDUCTION_REQUIRED','PAYROLL_REVIEW_REQUIRED'
    ));

update public.attendance_late_exemptions
set payroll_resolution_status = case
  when status='PENDING' then 'PENDING_HRD'
  when status='APPROVED' then 'EXEMPTED'
  when status='REJECTED' then 'DEDUCTION_REQUIRED'
  else 'NOT_RESOLVED'
end;

alter table public.attendance_late_exemption_audit
  add column if not exists previous_status text,
  add column if not exists new_status text,
  add column if not exists payroll_period_id uuid references public.payroll_periods(id) on delete restrict;

create index if not exists attendance_late_exemptions_payroll_period_idx
  on public.attendance_late_exemptions(payroll_period_id, status, attendance_date);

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
  v_period public.payroll_periods%rowtype;
  v_period_count integer := 0;
  v_id uuid;
begin
  if v_user is null then raise exception 'Sesi login berakhir.'; end if;
  select * into v_profile from public.user_profiles
    where id = v_user and is_active = true;
  if not found then raise exception 'Profil pengguna tidak aktif.'; end if;

  select * into v_attendance from public.attendance_records
    where id = p_attendance_record_id for update;
  if not found then raise exception 'Rekaman absensi tidak ditemukan.'; end if;
  if v_attendance.late_minutes <= 0 or v_attendance.status not in ('LATE','PRESENT') then
    raise exception 'Dispensasi hanya dapat diajukan untuk rekaman hadir yang terlambat.';
  end if;
  if v_attendance.check_in is null then
    raise exception 'Jam masuk aktual belum tersedia.';
  end if;
  if v_attendance.verification_status <> 'VERIFIED' then
    raise exception 'Absensi harus berstatus VERIFIED sebelum pengajuan dispensasi.';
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

  select count(*) into v_period_count
  from public.payroll_periods
  where v_attendance.attendance_date between start_date and end_date;
  if v_period_count > 1 then
    raise exception 'Tanggal absensi tercakup lebih dari satu periode payroll; periksa konfigurasi periode.';
  elsif v_period_count = 1 then
    select * into v_period from public.payroll_periods
    where v_attendance.attendance_date between start_date and end_date
    order by start_date desc limit 1 for update;
    if v_period.status in ('REVIEWED','APPROVED','PAID','CLOSED') then
      raise exception 'Periode payroll sudah final; gunakan prosedur koreksi payroll resmi.';
    end if;
    if exists(select 1 from public.payroll_runs
      where payroll_period_id=v_period.id and status in ('DRAFT','CALCULATED','REVIEWED','APPROVED','PAID','CLOSED')) then
      raise exception 'Payroll untuk periode ini sudah diproses; dispensasi tidak dapat ditambahkan secara retroaktif.';
    end if;
  end if;

  insert into public.attendance_late_exemptions
    (attendance_record_id, employee_id, attendance_date, check_in_snapshot,
     late_minutes_snapshot, payroll_period_id, reason_code, reason_detail,
     status, payroll_resolution_status, submitted_by)
  values
    (v_attendance.id, v_attendance.employee_id, v_attendance.attendance_date,
     v_attendance.check_in, v_attendance.late_minutes, v_period.id,
     p_reason_code, nullif(btrim(p_reason_detail),''), 'PENDING', 'PENDING_HRD', v_user)
  returning id into v_id;

  insert into public.attendance_late_exemption_audit
    (exemption_id, action, actor_id, actor_role, note,
     previous_status, new_status, payroll_period_id)
  values (v_id, 'SUBMITTED', v_user, v_profile.role,
    nullif(btrim(p_reason_detail),''), null, 'PENDING', v_period.id);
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
  v_attendance public.attendance_records%rowtype;
  v_period public.payroll_periods%rowtype;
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

  select * into v_attendance from public.attendance_records
    where id = v_exemption.attendance_record_id for update;
  if not found
    or v_attendance.attendance_date <> v_exemption.attendance_date
    or v_attendance.check_in is distinct from v_exemption.check_in_snapshot
    or v_attendance.late_minutes <> v_exemption.late_minutes_snapshot
    or v_attendance.verification_status <> 'VERIFIED'
    or v_attendance.late_minutes <= 0 then
    raise exception 'Data absensi berubah atau tidak lagi terverifikasi; periksa ulang absensi sebelum memutuskan dispensasi.';
  end if;

  if v_exemption.payroll_period_id is not null then
    select * into v_period from public.payroll_periods
      where id=v_exemption.payroll_period_id for update;
    if not found then raise exception 'Periode payroll terkait tidak ditemukan.'; end if;
    if v_period.status in ('REVIEWED','APPROVED','PAID','CLOSED') then
      raise exception 'Payroll sudah final; perubahan dispensasi harus melalui prosedur koreksi resmi.';
    end if;
    if exists(select 1 from public.payroll_runs
      where payroll_period_id=v_period.id and status in ('DRAFT','CALCULATED','REVIEWED','APPROVED','PAID','CLOSED')) then
      raise exception 'Payroll untuk periode ini sudah diproses; keputusan dispensasi tidak dapat diubah.';
    end if;
  end if;

  update public.attendance_late_exemptions
    set status = p_decision,
        payroll_resolution_status = case when p_decision='APPROVED' then 'EXEMPTED' else 'DEDUCTION_REQUIRED' end,
        decided_by = v_user,
        decided_at = now(),
        decision_note = btrim(p_decision_note),
        updated_at = now()
    where id = p_exemption_id;

  insert into public.attendance_late_exemption_audit
    (exemption_id, action, actor_id, actor_role, note,
     previous_status, new_status, payroll_period_id)
  values (p_exemption_id, p_decision, v_user, v_profile.role,
    btrim(p_decision_note), v_exemption.status, p_decision, v_exemption.payroll_period_id);
end;
$$;

-- A payroll run cannot be created while an exemption request in its period is unresolved.
create or replace function public.prevent_payroll_with_pending_late_exemptions()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_period public.payroll_periods%rowtype;
begin
  select * into v_period from public.payroll_periods
    where id=new.payroll_period_id;
  if not found then return new; end if;
  if new.run_type = 'NORMAL' and exists (
    select 1
    from public.attendance_records ar
    join public.payroll_periods p on p.id = new.payroll_period_id
    where ar.attendance_date between p.start_date and p.end_date
      and ar.late_minutes > 0
      and ar.status in ('LATE','PRESENT')
      and ar.check_in is not null
      and (ar.check_in at time zone 'Asia/Jakarta')::time >= time '09:00'
      and (
        ar.verification_status <> 'VERIFIED'
        or not exists (
          select 1 from public.attendance_late_exemptions x
          where x.attendance_record_id = ar.id and x.status = 'APPROVED'
        )
      )
  ) then
    raise exception 'Payroll ditahan: terdapat keterlambatan mulai pukul 09.00 yang belum diverifikasi atau belum memperoleh dispensasi disetujui. Formula nominal potongan 1 jam belum tersedia; selesaikan kebijakan payroll sebelum proses.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_prevent_payroll_with_pending_late_exemptions on public.payroll_runs;
create trigger trg_prevent_payroll_with_pending_late_exemptions
before insert on public.payroll_runs
for each row execute function public.prevent_payroll_with_pending_late_exemptions();

revoke all on function public.submit_attendance_late_exemption(uuid,text,text) from public;
revoke all on function public.decide_attendance_late_exemption(uuid,text,text) from public;
grant execute on function public.submit_attendance_late_exemption(uuid,text,text) to authenticated;
grant execute on function public.decide_attendance_late_exemption(uuid,text,text) to authenticated;

-- Preserve the verified attendance facts after a dispensation request exists.
-- Corrections must use a separately audited correction workflow.
create or replace function public.protect_attendance_with_late_exemption()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (
    select 1 from public.attendance_late_exemptions x
    where x.attendance_record_id = old.id
  ) and (
    new.employee_id is distinct from old.employee_id
    or new.work_schedule_id is distinct from old.work_schedule_id
    or new.attendance_date is distinct from old.attendance_date
    or new.check_in is distinct from old.check_in
    or new.check_out is distinct from old.check_out
    or new.late_minutes is distinct from old.late_minutes
    or new.effective_work_minutes is distinct from old.effective_work_minutes
    or new.status is distinct from old.status
    or new.verification_status is distinct from old.verification_status
  ) then
    raise exception 'Data absensi telah menjadi sumber pengajuan/keputusan dispensasi dan tidak dapat diubah langsung. Gunakan prosedur koreksi absensi yang diaudit.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_attendance_with_late_exemption on public.attendance_records;
create trigger trg_protect_attendance_with_late_exemption
before update on public.attendance_records
for each row execute function public.protect_attendance_with_late_exemption();
