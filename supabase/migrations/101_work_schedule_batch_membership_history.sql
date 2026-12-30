-- Migration 101: immutable membership history for work schedule batches.
-- work_schedules.batch_id remains the originating/owning batch. This table adds
-- explicit references from later batches without transferring ownership.
create table if not exists public.work_schedule_batch_items (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.work_schedule_batches(id) on delete restrict,
  work_schedule_id uuid not null references public.work_schedules(id) on delete restrict,
  action text not null check (action in ('CREATED','UPDATED','REFERENCED')),
  before_values jsonb,
  after_values jsonb not null default '{}'::jsonb,
  created_by uuid references public.user_profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint work_schedule_batch_items_batch_schedule_unique unique (batch_id, work_schedule_id)
);

create index if not exists idx_work_schedule_batch_items_batch
  on public.work_schedule_batch_items(batch_id, created_at, work_schedule_id);
create index if not exists idx_work_schedule_batch_items_schedule
  on public.work_schedule_batch_items(work_schedule_id, created_at desc);

alter table public.work_schedule_batch_items enable row level security;
grant select, insert on public.work_schedule_batch_items to authenticated;

drop policy if exists work_schedule_batch_items_hr_select on public.work_schedule_batch_items;
create policy work_schedule_batch_items_hr_select
  on public.work_schedule_batch_items for select to authenticated
  using (public.is_hr_admin());

drop policy if exists work_schedule_batch_items_hr_insert on public.work_schedule_batch_items;
create policy work_schedule_batch_items_hr_insert
  on public.work_schedule_batch_items for insert to authenticated
  with check (public.is_hr_admin());

-- Membership rows are append-only from the client. No update/delete grants or policies.
-- Batch membership insertion is atomic and never changes work_schedules.batch_id.
create or replace function public.add_work_schedule_batch_references(
  p_batch_id uuid,
  p_schedule_ids uuid[],
  p_action text default 'REFERENCED'
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_batch public.work_schedule_batches%rowtype;
  v_count integer := 0;
  v_schedule_count integer := 0;
begin
  if v_actor is null or not public.is_hr_admin() then
    raise exception 'Akses hanya untuk HRD atau Super Admin.';
  end if;
  if p_action not in ('CREATED','UPDATED','REFERENCED') then
    raise exception 'Jenis relasi batch tidak valid.';
  end if;
  if p_schedule_ids is null or cardinality(p_schedule_ids) = 0 then
    raise exception 'Pilih minimal satu jadwal untuk ditautkan.';
  end if;

  select * into v_batch
  from public.work_schedule_batches
  where id = p_batch_id
  for update;
  if not found then raise exception 'Batch jadwal tidak ditemukan.'; end if;
  if v_batch.status = 'CANCELLED' then raise exception 'Batch yang dibatalkan tidak dapat menerima anggota.'; end if;

  if (select count(distinct x) from unnest(p_schedule_ids) x) <> cardinality(p_schedule_ids) then
    raise exception 'Daftar jadwal mengandung ID duplikat.';
  end if;

  select count(*) into v_schedule_count
  from public.work_schedules ws
  where ws.id = any(p_schedule_ids)
    and ws.work_date between v_batch.start_date and v_batch.end_date;

  if v_schedule_count <> cardinality(p_schedule_ids) then
    raise exception 'Sebagian jadwal tidak ditemukan atau berada di luar periode batch.';
  end if;

  insert into public.work_schedule_batch_items(
    batch_id, work_schedule_id, action, before_values, after_values, created_by
  )
  select p_batch_id, ws.id, p_action,
    case when p_action = 'UPDATED' then
      coalesce((select old_log.old_values
        from public.work_schedule_audit_logs old_log
        where old_log.work_schedule_id = ws.id and old_log.action = 'UPDATE'
        order by old_log.changed_at desc limit 1), '{}'::jsonb)
      else null end,
    jsonb_build_object(
      'employee_id', ws.employee_id,
      'work_date', ws.work_date,
      'schedule_status', ws.schedule_status,
      'shift_id', ws.shift_id,
      'notes', ws.notes,
      'origin_batch_id', ws.batch_id
    ),
    v_actor
  from public.work_schedules ws
  where ws.id = any(p_schedule_ids)
  on conflict (batch_id, work_schedule_id) do nothing;

  get diagnostics v_count = row_count;
  return jsonb_build_object(
    'success', true,
    'batch_id', p_batch_id,
    'requested', cardinality(p_schedule_ids),
    'linked', v_count,
    'already_linked', cardinality(p_schedule_ids) - v_count,
    'ownership_preserved', true
  );
end;
$$;

revoke all on function public.add_work_schedule_batch_references(uuid,uuid[],text) from public;
grant execute on function public.add_work_schedule_batch_references(uuid,uuid[],text) to authenticated;

create or replace function public.get_work_schedule_batch_history(p_batch_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_batch public.work_schedule_batches%rowtype;
  v_items jsonb;
begin
  if auth.uid() is null or not public.is_hr_admin() then
    raise exception 'Akses hanya untuk HRD atau Super Admin.';
  end if;
  select * into v_batch from public.work_schedule_batches where id = p_batch_id;
  if not found then raise exception 'Batch jadwal tidak ditemukan.'; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'membership_id', bi.id,
    'batch_id', bi.batch_id,
    'work_schedule_id', ws.id,
    'employee_id', ws.employee_id,
    'work_date', ws.work_date,
    'schedule_status', ws.schedule_status,
    'shift_id', ws.shift_id,
    'notes', ws.notes,
    'origin_batch_id', ws.batch_id,
    'action', bi.action,
    'before_values', bi.before_values,
    'after_values', bi.after_values,
    'created_by', bi.created_by,
    'created_at', bi.created_at
  ) order by ws.work_date, ws.employee_id), '[]'::jsonb)
  into v_items
  from public.work_schedule_batch_items bi
  join public.work_schedules ws on ws.id = bi.work_schedule_id
  where bi.batch_id = p_batch_id
    and ws.work_date between v_batch.start_date and v_batch.end_date;

  return jsonb_build_object(
    'batch_id', p_batch_id,
    'batch_code', v_batch.batch_code,
    'total_members', jsonb_array_length(v_items),
    'items', v_items
  );
end;
$$;

revoke all on function public.get_work_schedule_batch_history(uuid) from public;
grant execute on function public.get_work_schedule_batch_history(uuid) to authenticated;



-- Convert an existing unbatched or already-owned schedule into a history reference.
-- The source work_schedules.batch_id is never changed by this operation.
create or replace function public.reference_existing_work_schedules_to_batch(
  p_batch_id uuid,
  p_schedule_ids uuid[]
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_batch public.work_schedule_batches%rowtype;
  v_schedule public.work_schedules%rowtype;
  v_id uuid;
  v_count integer := 0;
  v_skipped integer := 0;
begin
  if v_actor is null or not public.is_hr_admin() then
    raise exception 'Akses hanya untuk HRD atau Super Admin.';
  end if;
  if p_schedule_ids is null or cardinality(p_schedule_ids)=0 then
    raise exception 'Pilih minimal satu jadwal.';
  end if;
  select * into v_batch from public.work_schedule_batches where id=p_batch_id for update;
  if not found then raise exception 'Batch jadwal tidak ditemukan.'; end if;
  if v_batch.status='CANCELLED' then raise exception 'Batch yang dibatalkan tidak dapat menerima referensi.'; end if;
  if (select count(distinct id) from unnest(p_schedule_ids) id)<>cardinality(p_schedule_ids) then
    raise exception 'Daftar jadwal mengandung ID duplikat.';
  end if;

  foreach v_id in array p_schedule_ids loop
    select * into v_schedule from public.work_schedules where id=v_id for update;
    if not found then raise exception 'Jadwal % tidak ditemukan.',v_id; end if;
    if v_schedule.work_date < v_batch.start_date or v_schedule.work_date > v_batch.end_date then
      raise exception 'Jadwal % berada di luar periode batch.',v_id;
    end if;

    if exists (
      select 1 from public.work_schedule_batch_items
      where batch_id=p_batch_id and work_schedule_id=v_schedule.id
    ) then
      v_skipped:=v_skipped+1;
    else
      insert into public.work_schedule_batch_items(
        batch_id,work_schedule_id,action,before_values,after_values,created_by
      ) values (
        p_batch_id,v_schedule.id,'REFERENCED',null,
        jsonb_build_object(
          'employee_id',v_schedule.employee_id,'work_date',v_schedule.work_date,
          'schedule_status',v_schedule.schedule_status,'shift_id',v_schedule.shift_id,
          'notes',v_schedule.notes,'origin_batch_id',v_schedule.batch_id
        ),v_actor
      );
      v_count:=v_count+1;
    end if;
  end loop;

  return jsonb_build_object(
    'success',true,'batch_id',p_batch_id,'linked',v_count,'already_linked',v_skipped,
    'ownership_preserved',true
  );
end;
$$;

revoke all on function public.reference_existing_work_schedules_to_batch(uuid,uuid[]) from public;
grant execute on function public.reference_existing_work_schedules_to_batch(uuid,uuid[]) to authenticated;

-- Atomic manual schedule batch persistence. Existing schedule ownership is immutable:
-- updates create a new membership event but never rewrite work_schedules.batch_id.
create or replace function public.save_manual_work_schedule_batch(
  p_batch jsonb,
  p_changes jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_batch public.work_schedule_batches%rowtype;
  v_item jsonb;
  v_schedule_id uuid;
  v_employee_id uuid;
  v_work_date date;
  v_status text;
  v_shift_id uuid;
  v_notes text;
  v_action text;
  v_before jsonb;
  v_after jsonb;
  v_created integer := 0;
  v_updated integer := 0;
  v_referenced integer := 0;
  v_seen text[] := array[]::text[];
begin
  if v_actor is null or not public.is_hr_admin() then
    raise exception 'Akses hanya untuk HRD atau Super Admin.';
  end if;
  if jsonb_typeof(p_batch) <> 'object' or jsonb_typeof(p_changes) <> 'array' or jsonb_array_length(p_changes) = 0 then
    raise exception 'Payload batch manual tidak valid atau tidak memiliki perubahan.';
  end if;
  if length(coalesce(p_batch->>'batch_code','')) = 0 then raise exception 'Kode batch wajib diisi.'; end if;
  if (p_batch->>'start_date')::date is null or (p_batch->>'end_date')::date < (p_batch->>'start_date')::date then
    raise exception 'Periode batch tidak valid.';
  end if;

  -- Validate every requested cell and lock existing rows before creating anything.
  for v_item in select value from jsonb_array_elements(p_changes) loop
    v_employee_id := nullif(v_item->>'employee_id','')::uuid;
    v_work_date := nullif(v_item->>'work_date','')::date;
    v_status := v_item->>'schedule_status';
    v_shift_id := nullif(v_item->>'shift_id','')::uuid;
    if v_employee_id is null or v_work_date is null then raise exception 'Karyawan dan tanggal kerja wajib diisi.'; end if;
    if v_work_date < (p_batch->>'start_date')::date or v_work_date > (p_batch->>'end_date')::date then
      raise exception 'Tanggal jadwal berada di luar periode batch.';
    end if;
    if v_status not in ('SCHEDULED','DAY_OFF','HOLIDAY') then raise exception 'Status jadwal tidak valid.'; end if;
    if v_status = 'SCHEDULED' and v_shift_id is null then raise exception 'Jadwal KERJA wajib memiliki shift.'; end if;
    if v_status <> 'SCHEDULED' then v_shift_id := null; end if;
    if v_shift_id is not null and not exists(select 1 from public.shifts where id=v_shift_id and is_active=true) then
      raise exception 'Shift tidak aktif atau tidak ditemukan.';
    end if;
    if (v_employee_id::text||'|'||v_work_date::text) = any(v_seen) then
      raise exception 'Payload mengandung duplikasi karyawan dan tanggal.';
    end if;
    v_seen := array_append(v_seen, v_employee_id::text||'|'||v_work_date::text);

    v_schedule_id := nullif(v_item->>'id','')::uuid;
    if v_schedule_id is not null then
      perform 1 from public.work_schedules ws
       where ws.id=v_schedule_id and ws.employee_id=v_employee_id and ws.work_date=v_work_date
       for update;
      if not found then raise exception 'Jadwal berubah sejak Planner dimuat. Muat ulang periode.'; end if;
      if exists(select 1 from public.attendance_records ar where ar.work_schedule_id=v_schedule_id and ar.verification_status in ('VERIFIED','LOCKED')) then
        raise exception 'Jadwal memiliki absensi VERIFIED/LOCKED dan tidak dapat diubah.';
      end if;
    else
      perform 1 from public.work_schedules ws
       where ws.employee_id=v_employee_id and ws.work_date=v_work_date
       for update;
      if found then raise exception 'Jadwal karyawan pada tanggal ini sudah ada. Muat ulang dan gunakan jadwal yang ada.'; end if;
    end if;
  end loop;

  insert into public.work_schedule_batches(
    batch_code,department_id,location_label,position_id,start_date,end_date,
    schedule_pattern,total_employees,total_created,total_skipped,status,created_by
  ) values (
    p_batch->>'batch_code',
    nullif(p_batch->>'department_id','')::uuid,
    p_batch->>'location_label',
    nullif(p_batch->>'position_id','')::uuid,
    (p_batch->>'start_date')::date,(p_batch->>'end_date')::date,
    coalesce(p_batch->>'schedule_pattern','MANUAL / SIMPAN PERUBAHAN'),
    coalesce((p_batch->>'total_employees')::integer,0),
    jsonb_array_length(p_changes),coalesce((p_batch->>'total_skipped')::integer,0),
    'ACTIVE',v_actor
  ) returning * into v_batch;

  for v_item in select value from jsonb_array_elements(p_changes) loop
    v_employee_id := (v_item->>'employee_id')::uuid;
    v_work_date := (v_item->>'work_date')::date;
    v_status := v_item->>'schedule_status';
    v_shift_id := case when v_status='SCHEDULED' then nullif(v_item->>'shift_id','')::uuid else null end;
    v_notes := v_item->>'notes';
    v_schedule_id := nullif(v_item->>'id','')::uuid;

    if v_schedule_id is null then
      insert into public.work_schedules(employee_id,work_date,schedule_status,shift_id,notes,batch_id)
      values(v_employee_id,v_work_date,v_status,v_shift_id,v_notes,v_batch.id)
      returning id into v_schedule_id;
      v_action := 'CREATED';
      v_before := null;
      v_created := v_created + 1;
    else
      select jsonb_build_object(
        'employee_id',employee_id,'work_date',work_date,'schedule_status',schedule_status,
        'shift_id',shift_id,'notes',notes,'origin_batch_id',batch_id
      ) into v_before from public.work_schedules where id=v_schedule_id;

      update public.work_schedules
         set schedule_status=v_status,shift_id=v_shift_id,notes=v_notes
       where id=v_schedule_id;
      v_action := 'UPDATED';
      v_updated := v_updated + 1;
    end if;

    select jsonb_build_object(
      'employee_id',employee_id,'work_date',work_date,'schedule_status',schedule_status,
      'shift_id',shift_id,'notes',notes,'origin_batch_id',batch_id
    ) into v_after from public.work_schedules where id=v_schedule_id;

    insert into public.work_schedule_batch_items(
      batch_id,work_schedule_id,action,before_values,after_values,created_by
    ) values(v_batch.id,v_schedule_id,v_action,v_before,v_after,v_actor);
  end loop;

  update public.work_schedule_batches
     set total_created=v_created+v_updated,updated_at=now()
   where id=v_batch.id;

  return jsonb_build_object(
    'success',true,'batch_id',v_batch.id,'batch_code',v_batch.batch_code,
    'total_created',v_created,'total_updated',v_updated,'total_referenced',v_referenced,
    'membership_count',jsonb_array_length(p_changes),'ownership_preserved',true
  );
end;
$$;

revoke all on function public.save_manual_work_schedule_batch(jsonb,jsonb) from public;
grant execute on function public.save_manual_work_schedule_batch(jsonb,jsonb) to authenticated;
