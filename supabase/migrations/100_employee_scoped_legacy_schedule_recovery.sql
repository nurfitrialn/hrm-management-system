-- Employee-scoped, auditable legacy schedule recovery.
-- Replaces the generic recovery RPC with explicit employee selection support.
-- Existing 4-argument preview and 5-argument recovery signatures remain compatible.

create or replace function public.preview_legacy_schedule_batch_recovery(
  p_start_date date,
  p_end_date date,
  p_department_id uuid default null,
  p_location_label text default null,
  p_employee_ids uuid[] default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total_schedules integer;
  v_total_employees integer;
  v_groups jsonb;
  v_employees jsonb;
  v_status_counts jsonb;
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

  if p_employee_ids is not null and cardinality(p_employee_ids) = 0 then
    raise exception 'Daftar karyawan kosong. Pilih minimal satu karyawan atau gunakan preview tanpa filter pilihan.';
  end if;

  select count(ws.id)::integer, count(distinct ws.employee_id)::integer
    into v_total_schedules, v_total_employees
  from public.work_schedules ws
  join public.employees e on e.id=ws.employee_id
  where ws.batch_id is null
    and ws.work_date between p_start_date and p_end_date
    and (p_department_id is null or e.department_id=p_department_id)
    and (p_location_label is null or lower(trim(coalesce(e.placement,'')))=lower(trim(p_location_label)))
    and (p_employee_ids is null or e.id=any(p_employee_ids));

  select coalesce(jsonb_agg(jsonb_build_object(
    'department_id',g.department_id,'department_name',g.department_name,
    'location_label',g.location_label,'schedule_count',g.schedule_count,
    'employee_count',g.employee_count
  ) order by g.department_name,g.location_label),'[]'::jsonb)
  into v_groups
  from (
    select e.department_id,coalesce(d.name,'Tanpa Departemen') as department_name,
      coalesce(nullif(trim(e.placement),''),'Lokasi Tidak Diisi') as location_label,
      count(ws.id)::integer as schedule_count,count(distinct ws.employee_id)::integer as employee_count
    from public.work_schedules ws
    join public.employees e on e.id=ws.employee_id
    left join public.departments d on d.id=e.department_id
    where ws.batch_id is null and ws.work_date between p_start_date and p_end_date
      and (p_department_id is null or e.department_id=p_department_id)
      and (p_location_label is null or lower(trim(coalesce(e.placement,'')))=lower(trim(p_location_label)))
      and (p_employee_ids is null or e.id=any(p_employee_ids))
    group by e.department_id,d.name,coalesce(nullif(trim(e.placement),''),'Lokasi Tidak Diisi')
  ) g;

  select coalesce(jsonb_agg(to_jsonb(emp) order by emp.full_name,emp.npk),'[]'::jsonb)
  into v_employees
  from (
    select e.id as employee_id,e.npk,e.full_name,e.department_id,
      coalesce(d.name,'Tanpa Departemen') as department_name,
      coalesce(nullif(trim(e.placement),''),'Lokasi Tidak Diisi') as location_label,
      count(ws.id)::integer as schedule_count
    from public.work_schedules ws
    join public.employees e on e.id=ws.employee_id
    left join public.departments d on d.id=e.department_id
    where ws.batch_id is null and ws.work_date between p_start_date and p_end_date
      and (p_department_id is null or e.department_id=p_department_id)
      and (p_location_label is null or lower(trim(coalesce(e.placement,'')))=lower(trim(p_location_label)))
      and (p_employee_ids is null or e.id=any(p_employee_ids))
    group by e.id,e.npk,e.full_name,e.department_id,d.name,e.placement
  ) emp;

  select coalesce(jsonb_object_agg(status_key,status_count),'{}'::jsonb)
  into v_status_counts
  from (
    select ws.schedule_status as status_key,count(*)::integer as status_count
    from public.work_schedules ws join public.employees e on e.id=ws.employee_id
    where ws.batch_id is null and ws.work_date between p_start_date and p_end_date
      and (p_department_id is null or e.department_id=p_department_id)
      and (p_location_label is null or lower(trim(coalesce(e.placement,'')))=lower(trim(p_location_label)))
      and (p_employee_ids is null or e.id=any(p_employee_ids))
    group by ws.schedule_status
  ) sc;

  return jsonb_build_object(
    'start_date',p_start_date,'end_date',p_end_date,
    'department_id',p_department_id,'location_label',p_location_label,
    'total_schedules',coalesce(v_total_schedules,0),
    'total_employees',coalesce(v_total_employees,0),
    'groups',coalesce(v_groups,'[]'::jsonb),
    'employees',coalesce(v_employees,'[]'::jsonb),
    'status_counts',coalesce(v_status_counts,'{}'::jsonb)
  );
end;
$$;

create or replace function public.recover_legacy_schedule_batch_history(
  p_start_date date,
  p_end_date date,
  p_department_id uuid default null,
  p_location_label text default null,
  p_confirm boolean default false,
  p_employee_ids uuid[] default null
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
  v_processed_employees jsonb := '[]'::jsonb;
  v_total_created integer := 0;
  v_total_batches integer := 0;
  v_total_employees integer := 0;
  v_user_id uuid := auth.uid();
begin
  if not public.is_hr_admin() then
    raise exception 'Akses ditolak: hanya HRD/Super Admin yang dapat menjalankan recovery jadwal.';
  end if;
  if not p_confirm then raise exception 'Konfirmasi eksplisit diperlukan untuk menjalankan recovery.'; end if;
  if p_start_date is null or p_end_date is null or p_end_date < p_start_date then
    raise exception 'Rentang tanggal recovery tidak valid.';
  end if;
  if p_end_date - p_start_date > 366 then raise exception 'Recovery dibatasi maksimal 367 hari per proses.'; end if;
  if p_employee_ids is null or cardinality(p_employee_ids)=0 then
    raise exception 'Pemilihan karyawan wajib eksplisit. Preview seluruh hasil boleh dilakukan, tetapi recovery harus mengirim daftar employee_id terpilih.';
  end if;
  if exists (
    select 1 from unnest(p_employee_ids) selected(id)
    left join public.employees e on e.id=selected.id
    where e.id is null
  ) then raise exception 'Terdapat employee_id yang tidak valid.'; end if;

  perform pg_advisory_xact_lock(hashtext('recover_legacy_schedule_batch_history'));

  for v_group in
    select e.department_id,coalesce(d.name,'Tanpa Departemen') as department_name,
      coalesce(nullif(trim(e.placement),''),'Lokasi Tidak Diisi') as location_label,
      count(ws.id)::integer as schedule_count,count(distinct ws.employee_id)::integer as employee_count
    from public.work_schedules ws
    join public.employees e on e.id=ws.employee_id
    left join public.departments d on d.id=e.department_id
    where ws.batch_id is null and ws.work_date between p_start_date and p_end_date
      and e.id=any(p_employee_ids)
      and (p_department_id is null or e.department_id=p_department_id)
      and (p_location_label is null or lower(trim(coalesce(e.placement,'')))=lower(trim(p_location_label)))
    group by e.department_id,d.name,coalesce(nullif(trim(e.placement),''),'Lokasi Tidak Diisi')
    order by coalesce(d.name,'Tanpa Departemen'),coalesce(nullif(trim(e.placement),''),'Lokasi Tidak Diisi')
  loop
    v_batch_code := 'WS-REC-' || to_char(clock_timestamp() at time zone 'Asia/Jakarta','YYYYMMDDHH24MISS') || '-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,6));

    insert into public.work_schedule_batches(
      batch_code,department_id,location_label,position_id,start_date,end_date,
      schedule_pattern,total_employees,total_created,total_skipped,status,created_by
    ) values (
      v_batch_code,v_group.department_id,v_group.location_label,null,p_start_date,p_end_date,
      'LEGACY RECOVERY / EXISTING SCHEDULES',v_group.employee_count,v_group.schedule_count,0,'ACTIVE',v_user_id
    ) returning id into v_batch_id;

    update public.work_schedules ws set batch_id=v_batch_id
    from public.employees e
    where e.id=ws.employee_id and ws.batch_id is null
      and ws.work_date between p_start_date and p_end_date
      and e.id=any(p_employee_ids)
      and e.department_id is not distinct from v_group.department_id
      and coalesce(nullif(trim(e.placement),''),'Lokasi Tidak Diisi')=v_group.location_label
      and (p_department_id is null or e.department_id=p_department_id)
      and (p_location_label is null or lower(trim(coalesce(e.placement,'')))=lower(trim(p_location_label)));

    get diagnostics v_created=row_count;
    if v_created>0 then
      select count(distinct employee_id)::integer into v_employees from public.work_schedules where batch_id=v_batch_id;
      update public.work_schedule_batches set total_created=v_created,total_employees=v_employees,updated_at=now() where id=v_batch_id;
      v_total_created:=v_total_created+v_created;
      v_total_batches:=v_total_batches+1;
      v_total_employees:=v_total_employees+v_employees;
      v_batches:=v_batches||jsonb_build_array(jsonb_build_object(
        'batch_id',v_batch_id,'batch_code',v_batch_code,'department_name',v_group.department_name,
        'location_label',v_group.location_label,'schedule_count',v_created,'employee_count',v_employees
      ));
    else
      delete from public.work_schedule_batches where id=v_batch_id;
    end if;
  end loop;

  select coalesce(jsonb_agg(jsonb_build_object('employee_id',e.id,'npk',e.npk,'full_name',e.full_name)
    order by e.full_name,e.npk),'[]'::jsonb)
  into v_processed_employees
  from public.employees e
  where exists (select 1 from public.work_schedules ws where ws.employee_id=e.id and ws.batch_id in
    (select (item->>'batch_id')::uuid from jsonb_array_elements(v_batches) item));

  return jsonb_build_object(
    'success',true,'total_batches',v_total_batches,
    'total_schedules_linked',v_total_created,'total_employees_processed',v_total_employees,
    'total_schedules_skipped',0,'batches',v_batches,'employees',v_processed_employees
  );
end;
$$;

revoke all on function public.preview_legacy_schedule_batch_recovery(date,date,uuid,text) from public;
-- Remove the PR #210 unrestricted recovery signature. From this migration onward,
-- every recovery must supply a non-empty explicit employee_id list.
drop function if exists public.recover_legacy_schedule_batch_history(date,date,uuid,text,boolean);
revoke all on function public.preview_legacy_schedule_batch_recovery(date,date,uuid,text,uuid[]) from public;
revoke all on function public.recover_legacy_schedule_batch_history(date,date,uuid,text,boolean,uuid[]) from public;
grant execute on function public.preview_legacy_schedule_batch_recovery(date,date,uuid,text) to authenticated;
grant execute on function public.preview_legacy_schedule_batch_recovery(date,date,uuid,text,uuid[]) to authenticated;
grant execute on function public.recover_legacy_schedule_batch_history(date,date,uuid,text,boolean,uuid[]) to authenticated;
