-- Atomic fingerprint attendance draft persistence and safe schedule batch linkage.
-- No raw fingerprint rows or historical attendance/payroll rows are deleted.

create or replace function public.save_attendance_draft_batch(p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_user uuid := auth.uid();
  v_role text;
  v_row jsonb;
  v_employee_id uuid;
  v_schedule_id uuid;
  v_attendance_date date;
  v_existing public.attendance_records%rowtype;
  v_existing_count integer;
  v_inserted integer := 0;
  v_updated integer := 0;
  v_protected integer := 0;
  v_schedule_status text;
  v_batch_status text;
  v_verification text;
  v_seen text[] := array[]::text[];
  v_key text;
  v_status text;
  v_late integer;
  v_effective integer;
  v_check_in timestamptz;
  v_check_out timestamptz;
  v_notes text;
begin
  if v_user is null then raise exception 'Sesi login berakhir.'; end if;
  select role into v_role from public.user_profiles
  where id=v_user and is_active=true;
  if v_role not in ('HRD','SUPER_ADMIN') then
    raise exception 'Hanya HRD/SUPER_ADMIN dapat menyimpan draft absensi.';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows)=0 then
    raise exception 'Tidak ada kandidat draft untuk disimpan.';
  end if;
  if jsonb_array_length(p_rows)>5000 then
    raise exception 'Maksimal 5.000 kandidat per transaksi; pecah rentang tanggal.';
  end if;

  -- Validate every row and its schedule/batch before mutating any attendance.
  for v_row in select value from jsonb_array_elements(p_rows) loop
    v_employee_id := nullif(v_row->>'employee_id','')::uuid;
    v_schedule_id := nullif(v_row->>'work_schedule_id','')::uuid;
    v_attendance_date := nullif(v_row->>'attendance_date','')::date;
    v_check_in := nullif(v_row->>'check_in','')::timestamptz;
    v_check_out := nullif(v_row->>'check_out','')::timestamptz;
    v_late := greatest(0,coalesce((v_row->>'late_minutes')::integer,0));
    v_effective := greatest(0,coalesce((v_row->>'effective_work_minutes')::integer,0));
    v_status := coalesce(v_row->>'status','');
    v_notes := nullif(v_row->>'notes','');

    if v_employee_id is null or v_schedule_id is null or v_attendance_date is null then
      raise exception 'Karyawan, jadwal kerja, dan tanggal wajib tersedia pada setiap kandidat.';
    end if;
    if v_status not in ('PRESENT','LATE','PENDING','MISSING_IN','MISSING_OUT') then
      raise exception 'Status kandidat absensi tidak valid: %.',v_status;
    end if;
    if v_check_in is not null and v_check_out is not null and v_check_out<=v_check_in then
      raise exception 'Jam pulang harus setelah jam masuk.';
    end if;
    v_key := v_employee_id::text||'|'||v_attendance_date::text;
    if v_key=any(v_seen) then raise exception 'Terdapat kandidat duplikat untuk karyawan dan tanggal yang sama.'; end if;
    v_seen := array_append(v_seen,v_key);

    select ws.schedule_status,b.status
      into v_schedule_status,v_batch_status
    from public.work_schedules ws
    left join public.work_schedule_batches b on b.id=ws.batch_id
    where ws.id=v_schedule_id
      and ws.employee_id=v_employee_id
      and ws.work_date=v_attendance_date
    for key share of ws;

    if not found then
      raise exception 'Jadwal kerja tidak ditemukan atau tidak cocok dengan karyawan/tanggal (%).',v_key;
    end if;
    if v_schedule_status<>'SCHEDULED' then
      raise exception 'Kandidat % bukan jadwal kerja SCHEDULED; OFF/HOLIDAY harus diproses melalui alur lembur.',v_key;
    end if;
    if v_batch_status='CANCELLED' then
      raise exception 'Jadwal % berasal dari batch yang dibatalkan. Revisi/bentuk jadwal aktif terlebih dahulu.',v_key;
    end if;

    select count(*) into v_existing_count
    from public.attendance_records ar
    where ar.employee_id=v_employee_id and ar.attendance_date=v_attendance_date;
    if v_existing_count>1 then
      raise exception 'Ditemukan lebih dari satu absensi untuk %; bersihkan duplikasi melalui prosedur audit.',v_key;
    end if;

    select * into v_existing
    from public.attendance_records ar
    where ar.employee_id=v_employee_id and ar.attendance_date=v_attendance_date
    for update;

    if found then
      if v_existing.verification_status not in ('UNVERIFIED') then
        -- Preserve verified/locked records; never overwrite protected history.
        v_protected:=v_protected+1;
      elsif exists (
        select 1 from public.attendance_late_exemptions x
        where x.attendance_record_id=v_existing.id
      ) then
        raise exception 'Absensi % sudah menjadi sumber dispensasi; koreksi melalui prosedur audit resmi.',v_key;
      else
        v_updated:=v_updated+1;
      end if;
    else
      v_inserted:=v_inserted+1;
    end if;
  end loop;

  -- Validation completed for the entire batch; all mutations below are atomic.
  for v_row in select value from jsonb_array_elements(p_rows) loop
    v_employee_id := (v_row->>'employee_id')::uuid;
    v_schedule_id := (v_row->>'work_schedule_id')::uuid;
    v_attendance_date := (v_row->>'attendance_date')::date;
    v_check_in := nullif(v_row->>'check_in','')::timestamptz;
    v_check_out := nullif(v_row->>'check_out','')::timestamptz;
    v_late := greatest(0,coalesce((v_row->>'late_minutes')::integer,0));
    v_effective := greatest(0,coalesce((v_row->>'effective_work_minutes')::integer,0));
    v_status := v_row->>'status';
    v_notes := nullif(v_row->>'notes','');

    select * into v_existing
    from public.attendance_records ar
    where ar.employee_id=v_employee_id and ar.attendance_date=v_attendance_date
    for update;

    if found then
      if v_existing.verification_status='UNVERIFIED'
        and not exists(select 1 from public.attendance_late_exemptions x where x.attendance_record_id=v_existing.id) then
        update public.attendance_records
        set work_schedule_id=v_schedule_id,
            check_in=v_check_in,check_out=v_check_out,
            late_minutes=v_late,effective_work_minutes=v_effective,
            status=v_status,notes=v_notes,updated_at=now()
        where id=v_existing.id;
      end if;
    else
      insert into public.attendance_records
        (employee_id,work_schedule_id,attendance_date,check_in,check_out,
         late_minutes,effective_work_minutes,status,verification_status,notes)
      values
        (v_employee_id,v_schedule_id,v_attendance_date,v_check_in,v_check_out,
         v_late,v_effective,v_status,'UNVERIFIED',v_notes);
    end if;
  end loop;

  insert into public.audit_logs(actor_id,action,entity_table,before_data,after_data)
  values(
    v_user,'ATTENDANCE_DRAFT_BATCH_SAVED','attendance_records',
    jsonb_build_object('candidate_count',jsonb_array_length(p_rows)),
    jsonb_build_object('inserted',v_inserted,'updated',v_updated,'protected',v_protected,'saved_at',now())
  );

  return jsonb_build_object('success',true,'inserted',v_inserted,'updated',v_updated,'protected',v_protected);
end;
$$;

revoke all on function public.save_attendance_draft_batch(jsonb) from public;
grant execute on function public.save_attendance_draft_batch(jsonb) to authenticated;

comment on function public.save_attendance_draft_batch(jsonb) is
  'Atomically validates active schedule batch linkage and persists HRD fingerprint attendance drafts without changing raw fingerprint or protected attendance history.';
