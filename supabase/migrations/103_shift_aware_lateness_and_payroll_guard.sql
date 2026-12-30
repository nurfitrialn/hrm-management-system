-- Make lateness and the one-hour payroll review shift-aware.
-- No historical attendance rows are rewritten by this migration.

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
  v_scheduled_start time;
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
  select sh.start_time into v_scheduled_start
  from public.work_schedules ws
  join public.shifts sh on sh.id = ws.shift_id
  where ws.id = v_attendance.work_schedule_id;
  if v_scheduled_start is null then
    raise exception 'Jam mulai shift pada jadwal tidak ditemukan; periksa jadwal sebelum mengajukan dispensasi.';
  end if;
  if v_attendance.check_in <= ((v_attendance.attendance_date + v_scheduled_start) at time zone 'Asia/Jakarta') then
    raise exception 'Jam masuk aktual tidak melewati jam mulai shift; dispensasi keterlambatan tidak diperlukan.';
  end if;
  if v_attendance.verification_status <> 'VERIFIED' then
    raise exception 'Absensi harus berstatus VERIFIED sebelum pengajuan dispensasi.';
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
    join public.work_schedules ws on ws.id = ar.work_schedule_id
    join public.shifts sh on sh.id = ws.shift_id
    join public.payroll_periods p on p.id = new.payroll_period_id
    where ar.attendance_date between p.start_date and p.end_date
      and ar.late_minutes > 0
      and ar.status in ('LATE','PRESENT')
      and ar.check_in is not null
      and ar.check_in > ((ar.attendance_date + sh.start_time) at time zone 'Asia/Jakarta')
      and (
        ar.verification_status <> 'VERIFIED'
        or not exists (
          select 1 from public.attendance_late_exemptions x
          where x.attendance_record_id = ar.id and x.status = 'APPROVED'
        )
      )
  ) then
    raise exception 'Payroll ditahan: terdapat keterlambatan setelah jam mulai shift yang belum diverifikasi atau belum memperoleh dispensasi disetujui. Formula nominal potongan 1 jam belum tersedia; selesaikan kebijakan payroll sebelum proses.';
  end if;
  return new;
end;
$$;

revoke all on function public.submit_attendance_late_exemption(uuid,text,text) from public;
grant execute on function public.submit_attendance_late_exemption(uuid,text,text) to authenticated;
