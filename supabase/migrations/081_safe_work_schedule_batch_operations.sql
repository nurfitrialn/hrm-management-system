-- Safe work-schedule batch cancellation and revision.
-- Decisions are enforced atomically in PostgreSQL, not only in the browser.
-- Existing work_schedules, work_schedule_batches and work_schedule_audit_logs remain
-- the single source of truth; no attendance/overtime/payroll rows are deleted.

create or replace function public.get_work_schedule_batch_dependencies(p_batch_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_batch public.work_schedule_batches%rowtype;
  v_schedule_count integer := 0;
  v_attendance_count integer := 0;
  v_overtime_count integer := 0;
  v_payroll_count integer := 0;
begin
  if auth.uid() is null or not public.is_hr_admin() then
    raise exception 'Akses hanya untuk HRD atau Super Admin.';
  end if;

  select * into v_batch
  from public.work_schedule_batches
  where id = p_batch_id;

  if not found then raise exception 'Batch jadwal tidak ditemukan.'; end if;

  select count(*) into v_schedule_count
  from public.work_schedules
  where batch_id = p_batch_id;

  select count(*) into v_attendance_count
  from public.attendance_records ar
  join public.work_schedules ws on ws.id = ar.work_schedule_id
  where ws.batch_id = p_batch_id;

  select count(distinct ot.id) into v_overtime_count
  from public.overtime_records ot
  where exists (
    select 1
    from public.work_schedules ws
    where ws.batch_id = p_batch_id
      and (
        ot.source_work_schedule_id = ws.id
        or (ot.employee_id = ws.employee_id and ot.work_date = ws.work_date)
      )
  );

  select count(distinct pd.id) into v_payroll_count
  from public.payroll_details pd
  join public.payroll_runs pr on pr.id = pd.payroll_run_id
  join public.payroll_periods pp on pp.id = pr.payroll_period_id
  where pr.status <> 'REJECTED'
    and pp.start_date <= v_batch.end_date
    and pp.end_date >= v_batch.start_date
    and exists (
      select 1
      from public.work_schedules ws
      where ws.batch_id = p_batch_id
        and ws.employee_id = pd.employee_id
        and ws.work_date between pp.start_date and pp.end_date
    );

  return jsonb_build_object(
    'batch_id', p_batch_id,
    'schedule_count', v_schedule_count,
    'attendance_count', v_attendance_count,
    'overtime_count', v_overtime_count,
    'payroll_count', v_payroll_count,
    'can_cancel', (v_attendance_count = 0 and v_overtime_count = 0 and v_payroll_count = 0)
  );
end;
$$;

create or replace function public.cancel_work_schedule_batch(
  p_batch_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_batch public.work_schedule_batches%rowtype;
  v_dependencies jsonb;
  v_actor uuid := auth.uid();
begin
  if v_actor is null or not public.is_hr_admin() then
    raise exception 'Akses hanya untuk HRD atau Super Admin.';
  end if;
  if length(btrim(coalesce(p_reason, ''))) < 5 then
    raise exception 'Alasan pembatalan wajib diisi minimal 5 karakter.';
  end if;

  select * into v_batch
  from public.work_schedule_batches
  where id = p_batch_id
  for update;

  if not found then raise exception 'Batch jadwal tidak ditemukan.'; end if;
  if v_batch.status = 'CANCELLED' then
    return jsonb_build_object('success', true, 'already_cancelled', true);
  end if;
  if v_batch.status not in ('ACTIVE', 'REVISED') then
    raise exception 'Status batch tidak mengizinkan pembatalan.';
  end if;

  -- Lock every schedule row so FK-backed attendance/overtime inserts cannot
  -- race between the dependency check and the batch status update.
  perform 1 from public.work_schedules
  where batch_id = p_batch_id
  order by id
  for update;

  v_dependencies := public.get_work_schedule_batch_dependencies(p_batch_id);
  if coalesce((v_dependencies->>'attendance_count')::integer, 0) > 0
     or coalesce((v_dependencies->>'overtime_count')::integer, 0) > 0
     or coalesce((v_dependencies->>'payroll_count')::integer, 0) > 0 then
    raise exception 'Batch tidak dapat dibatalkan. Referensi ditemukan: absensi %, lembur %, payroll %. Gunakan Revisi Jadwal dan prosedur koreksi terkait; histori transaksi tidak dihapus.',
      v_dependencies->>'attendance_count',
      v_dependencies->>'overtime_count',
      v_dependencies->>'payroll_count';
  end if;

  update public.work_schedule_batches
  set status = 'CANCELLED',
      cancelled_by = v_actor,
      cancelled_at = now(),
      cancellation_reason = btrim(p_reason),
      updated_at = now()
  where id = p_batch_id;

  insert into public.audit_logs(actor_id, action, entity_table, entity_id, before_data, after_data)
  values (
    v_actor,
    'WORK_SCHEDULE_BATCH_CANCELLED',
    'work_schedule_batches',
    p_batch_id,
    to_jsonb(v_batch),
    to_jsonb(v_batch) || jsonb_build_object(
      'status', 'CANCELLED',
      'cancelled_by', v_actor,
      'cancelled_at', now(),
      'cancellation_reason', btrim(p_reason)
    )
  );

  return jsonb_build_object('success', true, 'dependencies', v_dependencies);
end;
$$;

create or replace function public.revise_work_schedule_batch(
  p_batch_id uuid,
  p_changes jsonb,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_batch public.work_schedule_batches%rowtype;
  v_actor uuid := auth.uid();
  v_change jsonb;
  v_schedule public.work_schedules%rowtype;
  v_status text;
  v_shift_id uuid;
  v_updated integer := 0;
  v_locked_payroll integer := 0;
  v_approved_overtime integer := 0;
begin
  if v_actor is null or not public.is_hr_admin() then
    raise exception 'Akses hanya untuk HRD atau Super Admin.';
  end if;
  if length(btrim(coalesce(p_reason, ''))) < 5 then
    raise exception 'Alasan revisi wajib diisi minimal 5 karakter.';
  end if;
  if jsonb_typeof(p_changes) <> 'array' or jsonb_array_length(p_changes) = 0 then
    raise exception 'Pilih minimal satu jadwal untuk direvisi.';
  end if;

  select * into v_batch
  from public.work_schedule_batches
  where id = p_batch_id
  for update;

  if not found then raise exception 'Batch jadwal tidak ditemukan.'; end if;
  if v_batch.status = 'CANCELLED' then
    raise exception 'Batch yang sudah dibatalkan tidak dapat direvisi.';
  end if;

  -- Lock all requested rows before validating or mutating any of them.
  for v_change in select value from jsonb_array_elements(p_changes) loop
    select * into v_schedule
    from public.work_schedules
    where id = nullif(v_change->>'id', '')::uuid
      and batch_id = p_batch_id
    for update;
    if not found then
      raise exception 'Jadwal % tidak lagi termasuk batch ini. Muat ulang detail.', v_change->>'id';
    end if;

    v_status := v_change->>'schedule_status';
    if v_status not in ('SCHEDULED', 'DAY_OFF', 'HOLIDAY') then
      raise exception 'Status jadwal tidak valid.';
    end if;
    v_shift_id := nullif(v_change->>'shift_id', '')::uuid;
    if v_status = 'SCHEDULED' and v_shift_id is null then
      raise exception 'Jadwal KERJA harus memiliki shift.';
    end if;
    if v_status <> 'SCHEDULED' then v_shift_id := null; end if;
    if v_shift_id is not null and not exists (
      select 1 from public.shifts where id = v_shift_id and is_active = true
    ) then
      raise exception 'Shift yang dipilih tidak aktif atau tidak ditemukan.';
    end if;
  end loop;

  -- Do not rewrite transactions already included in any payroll run snapshot.
  select count(distinct pd.id) into v_locked_payroll
  from public.payroll_details pd
  join public.payroll_runs pr on pr.id = pd.payroll_run_id
  join public.payroll_periods pp on pp.id = pr.payroll_period_id
  where pr.status <> 'REJECTED'
    and pp.start_date <= v_batch.end_date
    and pp.end_date >= v_batch.start_date
    and exists (
      select 1
      from public.work_schedules ws
      join jsonb_array_elements(p_changes) c(value)
        on ws.id = nullif(c.value->>'id', '')::uuid
      where ws.batch_id = p_batch_id
        and ws.employee_id = pd.employee_id
        and ws.work_date between pp.start_date and pp.end_date
    );

  if v_locked_payroll > 0 then
    raise exception 'Revisi ditolak: % rincian sudah masuk payroll run. Lakukan koreksi melalui mekanisme adjustment payroll; snapshot payroll tidak diubah.',
      v_locked_payroll;
  end if;

  -- Approved/paid overtime is an audited transaction and must be corrected
  -- through overtime management before its source schedule can be changed.
  select count(distinct ot.id) into v_approved_overtime
  from public.overtime_records ot
  where ot.status in ('APPROVED', 'PAID')
    and exists (
      select 1
      from public.work_schedules ws
      join jsonb_array_elements(p_changes) c(value)
        on ws.id = nullif(c.value->>'id', '')::uuid
      where ws.batch_id = p_batch_id
        and (
          ot.source_work_schedule_id = ws.id
          or (ot.employee_id = ws.employee_id and ot.work_date = ws.work_date)
        )
    );

  if v_approved_overtime > 0 then
    raise exception 'Revisi ditolak: terdapat % transaksi lembur APPROVED/PAID. Koreksi transaksi lembur terlebih dahulu; data lembur tidak dihapus.',
      v_approved_overtime;
  end if;

  perform set_config('app.work_schedule_change_reason', btrim(p_reason), true);
  for v_change in select value from jsonb_array_elements(p_changes) loop
    v_status := v_change->>'schedule_status';
    v_shift_id := nullif(v_change->>'shift_id', '')::uuid;
    if v_status <> 'SCHEDULED' then v_shift_id := null; end if;

    update public.work_schedules
    set schedule_status = v_status,
        shift_id = v_shift_id,
        notes = concat_ws(E'\n', nullif(notes, ''), 'Revisi batch ', v_batch.batch_code, ': ', btrim(p_reason))
    where id = nullif(v_change->>'id', '')::uuid
      and batch_id = p_batch_id;
    v_updated := v_updated + 1;
  end loop;

  update public.work_schedule_batches
  set status = 'REVISED', updated_at = now()
  where id = p_batch_id;

  insert into public.audit_logs(actor_id, action, entity_table, entity_id, before_data, after_data)
  values (
    v_actor,
    'WORK_SCHEDULE_BATCH_REVISED',
    'work_schedule_batches',
    p_batch_id,
    to_jsonb(v_batch),
    to_jsonb(v_batch) || jsonb_build_object(
      'status', 'REVISED',
      'updated_at', now(),
      'changed_rows', v_updated,
      'reason', btrim(p_reason)
    )
  );

  return jsonb_build_object(
    'success', true,
    'updated_rows', v_updated,
    'attendance_history_preserved', true,
    'reason', btrim(p_reason)
  );
end;
$$;

-- Row-level schedule audit must retain the actual HRD reason supplied by the RPC.
create or replace function public.log_work_schedule_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_old jsonb;
  v_new jsonb;
  v_employee_id uuid;
  v_work_date date;
  v_schedule_id uuid;
  v_reason text := nullif(current_setting('app.work_schedule_change_reason', true), '');
begin
  if tg_op = 'INSERT' then
    v_new := to_jsonb(new);
    v_employee_id := new.employee_id;
    v_work_date := new.work_date;
    v_schedule_id := new.id;
  elsif tg_op = 'UPDATE' then
    v_old := to_jsonb(old);
    v_new := to_jsonb(new);
    v_employee_id := new.employee_id;
    v_work_date := new.work_date;
    v_schedule_id := new.id;
    if v_old = v_new then return new; end if;
  else
    v_old := to_jsonb(old);
    v_employee_id := old.employee_id;
    v_work_date := old.work_date;
    v_schedule_id := old.id;
  end if;

  insert into public.work_schedule_audit_logs (
    work_schedule_id, employee_id, work_date, action,
    old_values, new_values, changed_by, change_reason
  ) values (
    v_schedule_id, v_employee_id, v_work_date, tg_op,
    v_old, v_new, v_actor,
    coalesce(v_reason, case
      when tg_op = 'INSERT' then 'Jadwal dibuat melalui modul Jadwal Kerja'
      when tg_op = 'UPDATE' then 'Jadwal diperbarui melalui modul Jadwal Kerja'
      else 'Jadwal dihapus melalui modul Jadwal Kerja'
    end)
  );

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

-- A cancelled batch may never receive new operational transactions afterwards.
create or replace function public.guard_cancelled_batch_schedule_usage()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_schedule_id uuid;
  v_batch_status text;
begin
  if tg_table_name = 'attendance_records' then
    v_schedule_id := new.work_schedule_id;
  elsif tg_table_name = 'overtime_records' then
    v_schedule_id := new.source_work_schedule_id;
    -- Manual overtime may not carry source_work_schedule_id; still protect
    -- a cancelled batch by the employee/date pair.
    if v_schedule_id is null then
      select ws.id into v_schedule_id
      from public.work_schedules ws
      join public.work_schedule_batches b on b.id = ws.batch_id
      where ws.employee_id = new.employee_id
        and ws.work_date = new.work_date
        and b.status = 'CANCELLED'
      limit 1
      for key share of ws, b;
    end if;
  end if;

  if v_schedule_id is not null then
    select b.status into v_batch_status
    from public.work_schedules ws
    join public.work_schedule_batches b on b.id = ws.batch_id
    where ws.id = v_schedule_id;

    if v_batch_status = 'CANCELLED' then
      raise exception 'Transaksi tidak dapat ditautkan ke jadwal dari batch yang sudah dibatalkan.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_cancelled_batch_attendance on public.attendance_records;
create trigger trg_guard_cancelled_batch_attendance
before insert or update of work_schedule_id on public.attendance_records
for each row execute function public.guard_cancelled_batch_schedule_usage();

drop trigger if exists trg_guard_cancelled_batch_overtime on public.overtime_records;
create trigger trg_guard_cancelled_batch_overtime
before insert or update of employee_id, work_date, source_work_schedule_id on public.overtime_records
for each row execute function public.guard_cancelled_batch_schedule_usage();

revoke all on function public.get_work_schedule_batch_dependencies(uuid) from public;
revoke all on function public.cancel_work_schedule_batch(uuid, text) from public;
revoke all on function public.revise_work_schedule_batch(uuid, jsonb, text) from public;
revoke all on function public.guard_cancelled_batch_schedule_usage() from public;
grant execute on function public.get_work_schedule_batch_dependencies(uuid) to authenticated;
grant execute on function public.cancel_work_schedule_batch(uuid, text) to authenticated;
grant execute on function public.revise_work_schedule_batch(uuid, jsonb, text) to authenticated;
