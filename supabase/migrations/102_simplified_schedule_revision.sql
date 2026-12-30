-- Simplified schedule workflow support.
-- This migration adds an atomic employee/date based revision path without changing
-- the original batch ownership or rewriting historical transactions.

create or replace function public.revise_work_schedules_by_employee_date(
  p_changes jsonb,
  p_reason text
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_item jsonb;
  v_schedule public.work_schedules%rowtype;
  v_employee_id uuid;
  v_work_date date;
  v_status text;
  v_shift_id uuid;
  v_seen text[] := array[]::text[];
  v_updated integer := 0;
  v_unchanged integer := 0;
  v_blocked integer := 0;
  v_before jsonb;
  v_after jsonb;
begin
  if v_actor is null or not public.is_hr_admin() then
    raise exception 'Akses hanya untuk HRD atau Super Admin.';
  end if;
  if length(btrim(coalesce(p_reason,''))) < 5 then
    raise exception 'Alasan perubahan wajib diisi minimal 5 karakter.';
  end if;
  if jsonb_typeof(p_changes) <> 'array' or jsonb_array_length(p_changes) = 0 then
    raise exception 'Tidak ada perubahan jadwal yang dikirim.';
  end if;

  -- Validate and lock every target before applying any update.
  for v_item in select value from jsonb_array_elements(p_changes) loop
    v_employee_id := nullif(v_item->>'employee_id','')::uuid;
    v_work_date := nullif(v_item->>'work_date','')::date;
    v_status := v_item->>'schedule_status';
    v_shift_id := nullif(v_item->>'shift_id','')::uuid;
    if v_employee_id is null or v_work_date is null then
      raise exception 'Karyawan dan tanggal jadwal wajib diisi.';
    end if;
    if v_status not in ('SCHEDULED','DAY_OFF','HOLIDAY') then
      raise exception 'Status jadwal tidak valid.';
    end if;
    if v_status='SCHEDULED' and v_shift_id is null then
      raise exception 'Jadwal KERJA wajib memiliki shift.';
    end if;
    if v_status<>'SCHEDULED' then v_shift_id:=null; end if;
    if v_shift_id is not null and not exists(
      select 1 from public.shifts where id=v_shift_id and is_active=true
    ) then raise exception 'Shift tidak aktif atau tidak ditemukan.'; end if;
    if (v_employee_id::text||'|'||v_work_date::text)=any(v_seen) then
      raise exception 'Perubahan mengandung karyawan/tanggal duplikat.';
    end if;
    v_seen:=array_append(v_seen,v_employee_id::text||'|'||v_work_date::text);

    select * into v_schedule
    from public.work_schedules
    where employee_id=v_employee_id and work_date=v_work_date
    for update;
    if not found then raise exception 'Jadwal % belum tersedia. Buat jadwal dahulu sebelum revisi.',v_work_date; end if;

    if v_item ? 'expected_schedule_id'
      and nullif(v_item->>'expected_schedule_id','')::uuid is distinct from v_schedule.id then
      raise exception 'Jadwal karyawan/tanggal berubah sejak kalender dimuat. Muat ulang sebelum menyimpan.';
    end if;

    if exists(select 1 from public.attendance_records ar
      where ar.work_schedule_id=v_schedule.id
        and ar.verification_status in ('VERIFIED','LOCKED')) then
      raise exception 'Revisi ditolak untuk %: sudah ada absensi VERIFIED/LOCKED.',v_work_date;
    end if;
    if exists(select 1 from public.overtime_records ot
      where ot.status in ('APPROVED','PAID')
        and (ot.source_work_schedule_id=v_schedule.id
          or (ot.employee_id=v_employee_id and ot.work_date=v_work_date))) then
      raise exception 'Revisi ditolak untuk %: ada lembur APPROVED/PAID.',v_work_date;
    end if;
    if exists(
      select 1 from public.payroll_details pd
      join public.payroll_runs pr on pr.id=pd.payroll_run_id
      join public.payroll_periods pp on pp.id=pr.payroll_period_id
      where pd.employee_id=v_employee_id
        and v_work_date between pp.start_date and pp.end_date
        and pr.status<>'REJECTED'
    ) then raise exception 'Revisi ditolak untuk %: sudah masuk snapshot payroll.',v_work_date; end if;
  end loop;

  perform set_config('app.work_schedule_change_reason',btrim(p_reason),true);
  for v_item in select value from jsonb_array_elements(p_changes) loop
    v_employee_id := (v_item->>'employee_id')::uuid;
    v_work_date := (v_item->>'work_date')::date;
    v_status := v_item->>'schedule_status';
    v_shift_id := case when v_status='SCHEDULED' then nullif(v_item->>'shift_id','')::uuid else null end;
    select * into v_schedule from public.work_schedules
      where employee_id=v_employee_id and work_date=v_work_date for update;

    if v_schedule.schedule_status=v_status and v_schedule.shift_id is not distinct from v_shift_id then
      v_unchanged:=v_unchanged+1;
      continue;
    end if;

    v_before:=jsonb_build_object(
      'employee_id',v_schedule.employee_id,'work_date',v_schedule.work_date,
      'schedule_status',v_schedule.schedule_status,'shift_id',v_schedule.shift_id,
      'batch_id',v_schedule.batch_id,'notes',v_schedule.notes
    );
    update public.work_schedules
      set schedule_status=v_status,
          shift_id=v_shift_id,
          notes=concat_ws(E'\n',nullif(notes,''),'Revisi kalender: ',btrim(p_reason))
      where id=v_schedule.id;
    select jsonb_build_object(
      'employee_id',employee_id,'work_date',work_date,
      'schedule_status',schedule_status,'shift_id',shift_id,
      'batch_id',batch_id,'notes',notes
    ) into v_after from public.work_schedules where id=v_schedule.id;

    -- Append an UPDATED membership event to the revision's own batch-independent
    -- audit log. Original work_schedules.batch_id and earlier memberships remain.
    insert into public.work_schedule_audit_logs(
      work_schedule_id,employee_id,work_date,action,old_values,new_values,changed_by,change_reason
    ) values (
      v_schedule.id,v_employee_id,v_work_date,'UPDATE',v_before,v_after,v_actor,btrim(p_reason)
    );
    v_updated:=v_updated+1;
  end loop;

  return jsonb_build_object(
    'success',true,'updated_rows',v_updated,'unchanged_rows',v_unchanged,
    'ownership_preserved',true,'reason',btrim(p_reason)
  );
end;
$$;

revoke all on function public.revise_work_schedules_by_employee_date(jsonb,text) from public;
grant execute on function public.revise_work_schedules_by_employee_date(jsonb,text) to authenticated;
