-- Reusable, scoped recovery for legacy work_schedules rows without batch_id.
-- Recovery only links existing schedule rows; it never inserts/updates schedule content.
-- Each invocation is atomic: batch creation and batch_id linkage commit or roll back together.

create or replace function public.preview_legacy_schedule_batch_recovery(
  p_start_date date,
  p_end_date date,
  p_department_id uuid default null,
  p_location_label text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result jsonb;
begin
  if not public.is_hr_admin() then
    raise exception 'Akses ditolak: hanya HRD/Super Admin yang dapat memeriksa recovery jadwal.';
  end if;
  if p_start_date is null or p_end_date is null or p_end_date < p_start_date then
    raise exception 'Rentang tanggal recovery tidak valid.';
  end if;
  if p_end_date - p_start_date > 366 then
    raise exception 'Preview recovery dibatasi maksimal 367 hari per proses.';
  end if;

  select jsonb_build_object(
    'start_date', p_start_date,
    'end_date', p_end_date,
    'department_id', p_department_id,
    'location_label', p_location_label,
    'total_schedules', count(ws.id),
    'total_employees', count(distinct ws.employee_id),
    'groups', coalesce(jsonb_agg(
      jsonb_build_object(
        'department_id', g.department_id,
        'department_name', g.department_name,
        'location_label', g.location_label,
        'schedule_count', g.schedule_count,
        'employee_count', g.employee_count
      ) order by g.department_name, g.location_label
    ) filter (where g.department_id is not null or g.location_label is not null), '[]'::jsonb)
  )
  into v_result
  from public.work_schedules ws
  join public.employees e on e.id = ws.employee_id
  left join public.departments d on d.id = e.department_id
  left join (
    select e2.department_id,
      coalesce(d2.name, 'Tanpa Departemen') as department_name,
      coalesce(nullif(trim(e2.placement), ''), 'Lokasi Tidak Diisi') as location_label,
      count(ws2.id) as schedule_count,
      count(distinct ws2.employee_id) as employee_count
    from public.work_schedules ws2
    join public.employees e2 on e2.id = ws2.employee_id
    left join public.departments d2 on d2.id = e2.department_id
    where ws2.batch_id is null
      and ws2.work_date between p_start_date and p_end_date
      and (p_department_id is null or e2.department_id = p_department_id)
      and (p_location_label is null or lower(trim(coalesce(e2.placement,''))) = lower(trim(p_location_label)))
    group by e2.department_id, d2.name, coalesce(nullif(trim(e2.placement), ''), 'Lokasi Tidak Diisi')
  ) g on true
  where ws.batch_id is null
    and ws.work_date between p_start_date and p_end_date
    and (p_department_id is null or e.department_id = p_department_id)
    and (p_location_label is null or lower(trim(coalesce(e.placement,''))) = lower(trim(p_location_label)));

  return coalesce(v_result, jsonb_build_object(
    'start_date',p_start_date,'end_date',p_end_date,
    'total_schedules',0,'total_employees',0,'groups','[]'::jsonb
  ));
end;
$$;

create or replace function public.recover_legacy_schedule_batch_history(
  p_start_date date,
  p_end_date date,
  p_department_id uuid default null,
  p_location_label text default null,
  p_confirm boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_group record;
  v_batch_id uuid;
  v_batch_code text;
  v_created integer;
  v_employees integer;
  v_batches jsonb := '[]'::jsonb;
  v_total_created integer := 0;
  v_total_batches integer := 0;
  v_user_id uuid := auth.uid();
begin
  if not public.is_hr_admin() then
    raise exception 'Akses ditolak: hanya HRD/Super Admin yang dapat menjalankan recovery jadwal.';
  end if;
  if not p_confirm then
    raise exception 'Konfirmasi eksplisit diperlukan untuk menjalankan recovery.';
  end if;
  if p_start_date is null or p_end_date is null or p_end_date < p_start_date then
    raise exception 'Rentang tanggal recovery tidak valid.';
  end if;
  if p_end_date - p_start_date > 366 then
    raise exception 'Recovery dibatasi maksimal 367 hari per proses.';
  end if;

  -- Serialize recovery calls to prevent two administrators claiming the same orphan rows.
  perform pg_advisory_xact_lock(hashtext('recover_legacy_schedule_batch_history'));

  for v_group in
    select e.department_id,
      coalesce(d.name, 'Tanpa Departemen') as department_name,
      coalesce(nullif(trim(e.placement), ''), 'Lokasi Tidak Diisi') as location_label,
      count(ws.id)::integer as schedule_count,
      count(distinct ws.employee_id)::integer as employee_count
    from public.work_schedules ws
    join public.employees e on e.id = ws.employee_id
    left join public.departments d on d.id = e.department_id
    where ws.batch_id is null
      and ws.work_date between p_start_date and p_end_date
      and (p_department_id is null or e.department_id = p_department_id)
      and (p_location_label is null or lower(trim(coalesce(e.placement,''))) = lower(trim(p_location_label)))
    group by e.department_id, d.name, coalesce(nullif(trim(e.placement), ''), 'Lokasi Tidak Diisi')
    order by coalesce(d.name, 'Tanpa Departemen'), coalesce(nullif(trim(e.placement), ''), 'Lokasi Tidak Diisi')
  loop
    v_batch_code := 'WS-REC-' || to_char(clock_timestamp() at time zone 'Asia/Jakarta', 'YYYYMMDDHH24MISS') || '-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,6));

    insert into public.work_schedule_batches (
      batch_code, department_id, location_label, position_id,
      start_date, end_date, schedule_pattern, total_employees,
      total_created, total_skipped, status, created_by
    ) values (
      v_batch_code, v_group.department_id, v_group.location_label, null,
      p_start_date, p_end_date, 'LEGACY RECOVERY / EXISTING SCHEDULES',
      v_group.employee_count, v_group.schedule_count, 0, 'ACTIVE', v_user_id
    ) returning id into v_batch_id;

    -- Only currently orphaned rows in this group are linked. Schedule values remain untouched.
    update public.work_schedules ws
       set batch_id = v_batch_id
      from public.employees e
     where e.id = ws.employee_id
       and ws.batch_id is null
       and ws.work_date between p_start_date and p_end_date
       and e.department_id is not distinct from v_group.department_id
       and coalesce(nullif(trim(e.placement), ''), 'Lokasi Tidak Diisi') = v_group.location_label
       and (p_department_id is null or e.department_id = p_department_id)
       and (p_location_label is null or lower(trim(coalesce(e.placement,''))) = lower(trim(p_location_label)));

    get diagnostics v_created = row_count;
    if v_created > 0 then
      select count(distinct employee_id)::integer into v_employees
        from public.work_schedules where batch_id = v_batch_id;
      update public.work_schedule_batches
         set total_created = v_created, total_employees = v_employees, updated_at = now()
       where id = v_batch_id;
      v_total_created := v_total_created + v_created;
      v_total_batches := v_total_batches + 1;
      v_batches := v_batches || jsonb_build_array(jsonb_build_object(
        'batch_id',v_batch_id,'batch_code',v_batch_code,
        'department_name',v_group.department_name,'location_label',v_group.location_label,
        'schedule_count',v_created,'employee_count',v_employees
      ));
    else
      delete from public.work_schedule_batches where id = v_batch_id;
    end if;
  end loop;

  return jsonb_build_object(
    'success', true,
    'total_batches', v_total_batches,
    'total_schedules_linked', v_total_created,
    'batches', v_batches
  );
end;
$$;

revoke all on function public.preview_legacy_schedule_batch_recovery(date,date,uuid,text) from public;
revoke all on function public.recover_legacy_schedule_batch_history(date,date,uuid,text,boolean) from public;
grant execute on function public.preview_legacy_schedule_batch_recovery(date,date,uuid,text) to authenticated;
grant execute on function public.recover_legacy_schedule_batch_history(date,date,uuid,text,boolean) to authenticated;
