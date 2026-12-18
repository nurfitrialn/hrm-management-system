-- Safe, audited deletion of one fingerprint import batch.
-- Raw logs are retained unless all dependency checks pass.
create or replace function public.delete_attendance_import_batch(p_import_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_import public.attendance_imports%rowtype;
  v_actor uuid := auth.uid();
  v_raw_count integer := 0;
  v_correction_count integer := 0;
  v_overtime_count integer := 0;
  v_verified_attendance_count integer := 0;
begin
  if v_actor is null then
    raise exception 'Sesi login tidak ditemukan.';
  end if;

  if not coalesce(public.current_app_role() in ('SUPER_ADMIN','HRD'), false) then
    raise exception 'Hanya SUPER_ADMIN atau HRD yang boleh menghapus batch import fingerprint.';
  end if;

  select *
    into v_import
    from public.attendance_imports
   where id = p_import_id
   for update;

  if not found then
    raise exception 'Batch import tidak ditemukan atau sudah dihapus.';
  end if;

  select count(*)::integer
    into v_raw_count
    from public.attendance_raw_logs
   where import_id = p_import_id;

  select count(*)::integer
    into v_correction_count
    from public.attendance_import_corrections
   where import_id = p_import_id;

  -- Raw fingerprint IDs may be direct sources of overtime records.
  select count(*)::integer
    into v_overtime_count
    from public.overtime_records ot
    join public.attendance_raw_logs r
      on r.id = ot.source_fingerprint_in_log_id
      or r.id = ot.source_fingerprint_out_log_id
   where r.import_id = p_import_id;

  if v_overtime_count > 0 then
    raise exception 'Batch tidak dapat dihapus: % raw fingerprint dari batch ini sudah menjadi sumber catatan lembur. Selesaikan atau pertahankan relasi lembur terlebih dahulu.', v_overtime_count;
  end if;

  -- Attendance records do not currently store raw-log source IDs.
  -- Conservatively block deletion if this batch overlaps VERIFIED/LOCKED
  -- attendance for the same employee and local work date (also check the
  -- preceding date for overnight shift scans).
  select count(*)::integer
    into v_verified_attendance_count
    from public.attendance_raw_logs r
    join public.employees e
      on e.npk = r.npk
    join public.attendance_records ar
      on ar.employee_id = e.id
     and ar.attendance_date between
         ((r.scan_at at time zone 'Asia/Jakarta')::date - 1)
         and (r.scan_at at time zone 'Asia/Jakarta')::date
     and ar.verification_status in ('VERIFIED','LOCKED')
   where r.import_id = p_import_id;

  if v_verified_attendance_count > 0 then
    raise exception 'Batch tidak dapat dihapus: ditemukan % relasi tanggal dengan absensi VERIFIED/LOCKED. Pertahankan data sumber untuk audit dan payroll.', v_verified_attendance_count;
  end if;

  -- Audit metadata/counts before deleting the source records.
  insert into public.audit_logs(
    actor_id,
    action,
    entity_table,
    entity_id,
    before_data,
    after_data
  ) values (
    v_actor,
    'DELETE_FINGERPRINT_IMPORT_BATCH',
    'attendance_imports',
    v_import.id,
    jsonb_build_object(
      'id', v_import.id,
      'file_name', v_import.file_name,
      'file_hash', v_import.file_hash,
      'source_device', v_import.source_device,
      'imported_by', v_import.imported_by,
      'imported_at', v_import.imported_at,
      'total_rows', v_import.total_rows,
      'accepted_rows', v_import.accepted_rows,
      'rejected_rows', v_import.rejected_rows,
      'status', v_import.status,
      'raw_log_count', v_raw_count,
      'correction_count', v_correction_count
    ),
    jsonb_build_object(
      'deleted', true,
      'deleted_by', v_actor,
      'deleted_at', now()
    )
  );

  delete from public.attendance_import_corrections
   where import_id = p_import_id;

  delete from public.attendance_raw_logs
   where import_id = p_import_id;

  delete from public.attendance_imports
   where id = p_import_id;

  return jsonb_build_object(
    'deleted', true,
    'import_id', p_import_id,
    'file_name', v_import.file_name,
    'deleted_raw_logs', v_raw_count,
    'deleted_corrections', v_correction_count
  );
end;
$$;

revoke all on function public.delete_attendance_import_batch(uuid) from public;
grant execute on function public.delete_attendance_import_batch(uuid) to authenticated;

comment on function public.delete_attendance_import_batch(uuid) is
  'Atomically deletes one fingerprint import batch by import_id after checking HR role, overtime source references, verified/locked attendance overlap, and writing an audit log.';
