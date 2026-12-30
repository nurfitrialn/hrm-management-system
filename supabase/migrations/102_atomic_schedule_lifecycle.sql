-- Migration 102: one atomic write path for every schedule-generation workflow.
-- work_schedules remains the operational source of truth. batch_id is immutable
-- origin ownership; later changes are recorded as append-only batch events.

alter table public.work_schedule_batches
  add column if not exists total_updated integer not null default 0 check (total_updated >= 0),
  add column if not exists total_referenced integer not null default 0 check (total_referenced >= 0),
  add column if not exists total_slots integer not null default 0 check (total_slots >= 0),
  add column if not exists total_unchanged integer not null default 0 check (total_unchanged >= 0),
  add column if not exists total_protected integer not null default 0 check (total_protected >= 0);

-- A schedule may be revised more than once in the same batch. Preserve every
-- event rather than overwriting history; only duplicate REFERENCED membership
-- is forbidden for a given target batch and schedule.
alter table public.work_schedule_batch_items
  drop constraint if exists work_schedule_batch_items_batch_schedule_unique;

alter table public.work_schedule_batch_items
  drop constraint if exists work_schedule_batch_items_action_check;
alter table public.work_schedule_batch_items
  add constraint work_schedule_batch_items_action_check
  check (action in ('CREATED','UPDATED','REFERENCED','RECOVERED'));


create unique index if not exists work_schedule_batch_items_reference_unique
  on public.work_schedule_batch_items(batch_id, work_schedule_id)
  where action = 'REFERENCED';

-- Automatically record batch-originated inserts and audited updates. This also
-- captures revisions performed by the existing revise_work_schedule_batch RPC.
create or replace function public.guard_work_schedule_batch_origin()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if old.batch_id is not null and new.batch_id is not null and old.batch_id<>new.batch_id then
    raise exception 'Batch asal jadwal tidak boleh dipindahkan. Gunakan relasi REFERENCED untuk batch lain.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_work_schedule_batch_origin on public.work_schedules;
create trigger trg_guard_work_schedule_batch_origin
before update of batch_id on public.work_schedules
for each row execute function public.guard_work_schedule_batch_origin();
revoke all on function public.guard_work_schedule_batch_origin() from public;

create or replace function public.capture_work_schedule_batch_event()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_batch_id uuid;
  v_reason text;
  v_action text;
  v_before jsonb;
  v_after jsonb;
begin
  if tg_op='INSERT' then
    v_batch_id:=new.batch_id;
    if v_batch_id is null then return new; end if;
    v_action:='CREATED';
    v_before:=null;
    v_after:=jsonb_build_object(
      'employee_id',new.employee_id,'work_date',new.work_date,
      'schedule_status',new.schedule_status,'shift_id',new.shift_id,
      'notes',new.notes,'origin_batch_id',new.batch_id
    );
  else
    v_reason:=nullif(current_setting('app.work_schedule_change_reason',true),'');
    if new.batch_id is distinct from old.batch_id and new.batch_id is not null then
      v_batch_id:=new.batch_id;
      v_action:=case when old.batch_id is null then 'RECOVERED' else 'UPDATED' end;
    elsif v_reason is not null then
      v_batch_id:=coalesce(nullif(current_setting('app.work_schedule_change_batch_id',true),'')::uuid,new.batch_id);
      v_action:='UPDATED';
    else
      return new;
    end if;
    if v_batch_id is null or to_jsonb(old)=to_jsonb(new) then return new; end if;
    v_before:=jsonb_build_object(
      'employee_id',old.employee_id,'work_date',old.work_date,
      'schedule_status',old.schedule_status,'shift_id',old.shift_id,
      'notes',old.notes,'origin_batch_id',old.batch_id
    );
    v_after:=jsonb_build_object(
      'employee_id',new.employee_id,'work_date',new.work_date,
      'schedule_status',new.schedule_status,'shift_id',new.shift_id,
      'notes',new.notes,'origin_batch_id',new.batch_id,
      'change_reason',v_reason
    );
  end if;

  insert into public.work_schedule_batch_items(
    batch_id,work_schedule_id,action,before_values,after_values,created_by
  ) values(v_batch_id,new.id,v_action,v_before,v_after,auth.uid());
  return new;
end;
$$;

drop trigger if exists trg_capture_work_schedule_batch_event on public.work_schedules;
create trigger trg_capture_work_schedule_batch_event
after insert or update on public.work_schedules
for each row execute function public.capture_work_schedule_batch_event();

revoke all on function public.capture_work_schedule_batch_event() from public;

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
  select * into v_batch from public.work_schedule_batches where id=p_batch_id;
  if not found then raise exception 'Batch jadwal tidak ditemukan.'; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'membership_id',bi.id,'batch_id',bi.batch_id,
    'work_schedule_id',ws.id,'employee_id',ws.employee_id,
    'work_date',ws.work_date,'schedule_status',ws.schedule_status,
    'shift_id',ws.shift_id,'notes',ws.notes,
    'origin_batch_id',ws.batch_id,'action',bi.action,
    'before_values',bi.before_values,'after_values',bi.after_values,
    'created_by',bi.created_by,'created_at',bi.created_at
  ) order by bi.created_at,bi.id),'[]'::jsonb)
  into v_items
  from public.work_schedule_batch_items bi
  join public.work_schedules ws on ws.id=bi.work_schedule_id
  where bi.batch_id=p_batch_id
    and ws.work_date between v_batch.start_date and v_batch.end_date;

  return jsonb_build_object(
    'batch_id',p_batch_id,'batch_code',v_batch.batch_code,
    'total_members',(select count(distinct item.value->>'work_schedule_id') from jsonb_array_elements(v_items) as item(value)),
    'total_events',jsonb_array_length(v_items),'items',v_items
  );
end;
$$;

revoke all on function public.get_work_schedule_batch_history(uuid) from public;
grant execute on function public.get_work_schedule_batch_history(uuid) to authenticated;

-- Idempotent explicit cross-batch references. Origin ownership never changes.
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
  v_linked integer := 0;
  v_existing integer := 0;
begin
  if v_actor is null or not public.is_hr_admin() then
    raise exception 'Akses hanya untuk HRD atau Super Admin.';
  end if;
  if p_schedule_ids is null or cardinality(p_schedule_ids)=0 then
    raise exception 'Pilih minimal satu jadwal untuk direferensikan.';
  end if;
  if (select count(distinct x) from unnest(p_schedule_ids) as ids(x))<>cardinality(p_schedule_ids) then
    raise exception 'Daftar jadwal mengandung ID duplikat.';
  end if;
  select * into v_batch from public.work_schedule_batches where id=p_batch_id for update;
  if not found then raise exception 'Batch target tidak ditemukan.'; end if;
  if v_batch.status='CANCELLED' then raise exception 'Batch yang dibatalkan tidak dapat menerima referensi.'; end if;

  foreach v_id in array p_schedule_ids loop
    select * into v_schedule from public.work_schedules where id=v_id for update;
    if not found then raise exception 'Jadwal % tidak ditemukan.',v_id; end if;
    if v_schedule.work_date<v_batch.start_date or v_schedule.work_date>v_batch.end_date then
      raise exception 'Jadwal % berada di luar periode batch target.',v_id;
    end if;
    if v_schedule.batch_id=p_batch_id then
      v_existing:=v_existing+1;
    elsif exists(select 1 from public.work_schedule_batch_items where batch_id=p_batch_id and work_schedule_id=v_id) then
      v_existing:=v_existing+1;
    else
      insert into public.work_schedule_batch_items(
        batch_id,work_schedule_id,action,before_values,after_values,created_by
      ) values(
        p_batch_id,v_id,'REFERENCED',null,
        jsonb_build_object(
          'employee_id',v_schedule.employee_id,'work_date',v_schedule.work_date,
          'schedule_status',v_schedule.schedule_status,'shift_id',v_schedule.shift_id,
          'notes',v_schedule.notes,'origin_batch_id',v_schedule.batch_id
        ),v_actor
      ) on conflict (batch_id,work_schedule_id) where action='REFERENCED' do nothing;
      if found then v_linked:=v_linked+1; else v_existing:=v_existing+1; end if;
    end if;
  end loop;

  update public.work_schedule_batches
    set total_referenced=(select count(*) from public.work_schedule_batch_items
      where batch_id=p_batch_id and action='REFERENCED'),updated_at=now()
  where id=p_batch_id;

  return jsonb_build_object(
    'success',true,'batch_id',p_batch_id,'linked',v_linked,
    'already_linked',v_existing,'ownership_preserved',true
  );
end;
$$;
revoke all on function public.reference_existing_work_schedules_to_batch(uuid,uuid[]) from public;
grant execute on function public.reference_existing_work_schedules_to_batch(uuid,uuid[]) to authenticated;

-- One transaction for create/update schedule batch operations.
-- New schedules receive batch_id; updates retain their original batch_id.
create or replace function public.apply_work_schedule_batch_changes(
  p_batch jsonb,
  p_changes jsonb,
  p_allow_updates boolean default false,
  p_reason text default null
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
  v_schedule public.work_schedules%rowtype;
  v_schedule_id uuid;
  v_employee_id uuid;
  v_work_date date;
  v_status text;
  v_shift_id uuid;
  v_notes text;
  v_key text;
  v_seen text[] := array[]::text[];
  v_created integer := 0;
  v_updated integer := 0;
  v_unchanged integer := 0;
  v_total_slots integer;
  v_total_skipped integer;
  v_total_protected integer;
begin
  if v_actor is null or not public.is_hr_admin() then
    raise exception 'Akses hanya untuk HRD atau Super Admin.';
  end if;
  if jsonb_typeof(p_batch) is distinct from 'object' then
    raise exception 'Metadata batch tidak valid.';
  end if;
  if jsonb_typeof(p_changes) is distinct from 'array' then
    raise exception 'Daftar perubahan jadwal tidak valid.';
  end if;
  if jsonb_array_length(p_changes)=0 then
    raise exception 'Batch tidak memiliki perubahan jadwal.';
  end if;
  if jsonb_array_length(p_changes)>20000 then
    raise exception 'Maksimal 20.000 perubahan per batch. Pecah proses berdasarkan periode atau departemen.';
  end if;
  if nullif(btrim(p_batch->>'batch_code'),'') is null then
    raise exception 'Kode batch wajib diisi.';
  end if;
  if nullif(p_batch->>'start_date','') is null or nullif(p_batch->>'end_date','') is null
     or (p_batch->>'end_date')::date < (p_batch->>'start_date')::date then
    raise exception 'Periode batch tidak valid.';
  end if;
  if coalesce(p_allow_updates,false) and length(btrim(coalesce(p_reason,'')))<5 then
    raise exception 'Alasan perubahan jadwal wajib diisi minimal 5 karakter.';
  end if;

  v_total_slots := greatest(0,coalesce((p_batch->>'total_slots')::integer,jsonb_array_length(p_changes)));
  v_total_skipped := greatest(0,coalesce((p_batch->>'total_skipped')::integer,0));
  v_total_protected := greatest(0,coalesce((p_batch->>'total_protected')::integer,0));
  v_unchanged := greatest(0,coalesce((p_batch->>'total_unchanged')::integer,0));

  -- Validate all rows and acquire row locks before creating the batch.
  for v_item in select value from jsonb_array_elements(p_changes) loop
    v_employee_id := nullif(v_item->>'employee_id','')::uuid;
    v_work_date := nullif(v_item->>'work_date','')::date;
    v_status := v_item->>'schedule_status';
    v_shift_id := nullif(v_item->>'shift_id','')::uuid;
    v_notes := v_item->>'notes';

    if v_employee_id is null or v_work_date is null then
      raise exception 'Karyawan dan tanggal kerja wajib diisi.';
    end if;
    if v_work_date < (p_batch->>'start_date')::date or v_work_date > (p_batch->>'end_date')::date then
      raise exception 'Tanggal % berada di luar periode batch.',v_work_date;
    end if;
    if v_status is null or v_status not in ('SCHEDULED','DAY_OFF','HOLIDAY') then
      raise exception 'Status jadwal tidak valid untuk %.',v_work_date;
    end if;
    if v_status='SCHEDULED' and v_shift_id is null then
      raise exception 'Shift wajib dipilih untuk jadwal Kerja tanggal %.',v_work_date;
    end if;
    if v_status<>'SCHEDULED' then v_shift_id:=null; end if;
    if v_shift_id is not null and not exists(
      select 1 from public.shifts where id=v_shift_id and is_active=true
    ) then raise exception 'Shift tidak aktif atau tidak ditemukan.'; end if;

    v_key:=v_employee_id::text||'|'||v_work_date::text;
    if v_key=any(v_seen) then raise exception 'Duplikasi employee_id + work_date pada payload: %.',v_key; end if;
    v_seen:=array_append(v_seen,v_key);

    v_schedule_id:=nullif(v_item->>'id','')::uuid;
    if v_schedule_id is null then
      perform 1 from public.work_schedules
       where employee_id=v_employee_id and work_date=v_work_date
       for update;
      if found then
        raise exception 'Jadwal % sudah dibuat oleh proses lain. Muat ulang Planner sebelum menyimpan.',v_key;
      end if;
    else
      select * into v_schedule from public.work_schedules
       where id=v_schedule_id and employee_id=v_employee_id and work_date=v_work_date
       for update;
      if not found then
        raise exception 'Jadwal % berubah sejak Planner dimuat. Muat ulang sebelum menyimpan.',v_key;
      end if;
      if not coalesce(p_allow_updates,false) then
        raise exception 'Batch ini hanya diizinkan membuat jadwal baru; jadwal existing tidak boleh ditimpa.';
      end if;
      if exists(select 1 from public.attendance_records ar
        where ar.work_schedule_id=v_schedule_id) then
        raise exception 'Jadwal % sudah memiliki record absensi. Koreksi jadwal harus melalui prosedur pemeriksaan absensi; data absensi tidak diubah.',v_key;
      end if;
      if exists(select 1 from public.overtime_records ot
        where ot.status in ('APPROVED','PAID')
          and (ot.source_work_schedule_id=v_schedule_id or (ot.employee_id=v_employee_id and ot.work_date=v_work_date))) then
        raise exception 'Jadwal % memiliki lembur APPROVED/PAID dan tidak dapat diubah.',v_key;
      end if;
      if exists(
        select 1 from public.payroll_details pd
        join public.payroll_runs pr on pr.id=pd.payroll_run_id
        join public.payroll_periods pp on pp.id=pr.payroll_period_id
        where pd.employee_id=v_employee_id and v_work_date between pp.start_date and pp.end_date
          and pr.status<>'REJECTED'
      ) then raise exception 'Jadwal % sudah masuk snapshot payroll dan tidak dapat diubah.',v_key; end if;
    end if;
  end loop;

  insert into public.work_schedule_batches(
    batch_code,department_id,location_label,position_id,start_date,end_date,
    schedule_pattern,total_employees,total_created,total_skipped,total_updated,
    total_referenced,total_slots,total_unchanged,total_protected,status,created_by
  ) values(
    p_batch->>'batch_code',nullif(p_batch->>'department_id','')::uuid,
    coalesce(nullif(p_batch->>'location_label',''),'Semua Lokasi'),
    nullif(p_batch->>'position_id','')::uuid,
    (p_batch->>'start_date')::date,(p_batch->>'end_date')::date,
    coalesce(p_batch->>'schedule_pattern','MANUAL'),
    greatest(0,coalesce((p_batch->>'total_employees')::integer,0)),
    0,v_total_skipped,0,0,v_total_slots,0,v_total_protected,'ACTIVE',v_actor
  ) returning * into v_batch;

  perform set_config('app.work_schedule_change_reason',
    coalesce(nullif(btrim(p_reason),''),'Pembuatan / pembaruan jadwal melalui Planner'),true);
  perform set_config('app.work_schedule_change_batch_id',v_batch.id::text,true);

  for v_item in select value from jsonb_array_elements(p_changes) loop
    v_employee_id := (v_item->>'employee_id')::uuid;
    v_work_date := (v_item->>'work_date')::date;
    v_status := v_item->>'schedule_status';
    v_shift_id := case when v_status='SCHEDULED' then nullif(v_item->>'shift_id','')::uuid else null end;
    v_notes := v_item->>'notes';
    v_schedule_id := nullif(v_item->>'id','')::uuid;

    if v_schedule_id is null then
      insert into public.work_schedules(employee_id,work_date,schedule_status,shift_id,notes,batch_id,created_by)
      values(v_employee_id,v_work_date,v_status,v_shift_id,v_notes,v_batch.id,v_actor);
      v_created:=v_created+1;
    else
      select * into v_schedule from public.work_schedules where id=v_schedule_id;
      if v_schedule.schedule_status=v_status and v_schedule.shift_id is not distinct from v_shift_id
         and v_schedule.notes is not distinct from v_notes then
        v_unchanged:=v_unchanged+1;
      else
        update public.work_schedules
          set schedule_status=v_status,shift_id=v_shift_id,notes=v_notes
        where id=v_schedule_id;
        v_updated:=v_updated+1;
      end if;
    end if;
  end loop;

  if v_created+v_updated=0 then
    raise exception 'Tidak ada perubahan jadwal yang perlu disimpan. Batch tidak dibuat.';
  end if;

  update public.work_schedule_batches
    set total_created=v_created,total_updated=v_updated,total_unchanged=v_unchanged,
        total_skipped=v_total_skipped, total_protected=v_total_protected,
        updated_at=now()
  where id=v_batch.id;

  return jsonb_build_object(
    'success',true,'batch_id',v_batch.id,'batch_code',v_batch.batch_code,
    'total_created',v_created,'total_updated',v_updated,
    'total_unchanged',v_unchanged,'total_skipped',v_total_skipped,
    'total_protected',v_total_protected,'total_slots',v_total_slots,
    'membership_count',v_created+v_updated,'ownership_preserved',true
  );
end;
$$;

revoke all on function public.apply_work_schedule_batch_changes(jsonb,jsonb,boolean,text) from public;
grant execute on function public.apply_work_schedule_batch_changes(jsonb,jsonb,boolean,text) to authenticated;

-- Keep the old RPC name as a compatibility wrapper while clients roll forward.
create or replace function public.save_manual_work_schedule_batch(p_batch jsonb,p_changes jsonb)
returns jsonb
language sql
security invoker
set search_path = public
as $$
  select public.apply_work_schedule_batch_changes(
    p_batch,p_changes,true,'Perubahan manual dari Planner'
  );
$$;
revoke all on function public.save_manual_work_schedule_batch(jsonb,jsonb) from public;
grant execute on function public.save_manual_work_schedule_batch(jsonb,jsonb) to authenticated;

-- Bulk deletion is atomic and restricted to legacy rows without dependencies.
create or replace function public.delete_legacy_work_schedules_safely(
  p_schedule_ids uuid[],
  p_reason text
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_id uuid;
  v_schedule public.work_schedules%rowtype;
  v_deleted integer := 0;
begin
  if auth.uid() is null or not public.is_hr_admin() then
    raise exception 'Akses hanya untuk HRD atau Super Admin.';
  end if;
  if p_schedule_ids is null or cardinality(p_schedule_ids)=0 then
    raise exception 'Pilih minimal satu jadwal.';
  end if;
  if length(btrim(coalesce(p_reason,'')))<5 then
    raise exception 'Alasan penghapusan wajib diisi minimal 5 karakter.';
  end if;
  if (select count(distinct x) from unnest(p_schedule_ids) as ids(x))<>cardinality(p_schedule_ids) then
    raise exception 'Daftar jadwal mengandung ID duplikat.';
  end if;

  foreach v_id in array p_schedule_ids loop
    select * into v_schedule from public.work_schedules where id=v_id for update;
    if not found then raise exception 'Jadwal % tidak ditemukan. Tidak ada jadwal yang dihapus.',v_id; end if;
    if v_schedule.batch_id is not null then
      raise exception 'Jadwal % sudah memiliki batch asal. Jangan hapus jadwal langsung.',v_id;
    end if;
    if exists(select 1 from public.work_schedule_batch_items where work_schedule_id=v_id) then
      raise exception 'Jadwal % memiliki histori batch dan tidak boleh dihapus.',v_id;
    end if;
    if exists(select 1 from public.attendance_records where work_schedule_id=v_id) then
      raise exception 'Jadwal % memiliki histori absensi dan tidak boleh dihapus.',v_id;
    end if;
    if exists(select 1 from public.overtime_records where source_work_schedule_id=v_id
      or (employee_id=v_schedule.employee_id and work_date=v_schedule.work_date and status in ('APPROVED','PAID'))) then
      raise exception 'Jadwal % memiliki histori lembur dan tidak boleh dihapus.',v_id;
    end if;
    if exists(
      select 1 from public.payroll_details pd
      join public.payroll_runs pr on pr.id=pd.payroll_run_id
      join public.payroll_periods pp on pp.id=pr.payroll_period_id
      where pd.employee_id=v_schedule.employee_id
        and v_schedule.work_date between pp.start_date and pp.end_date
        and pr.status<>'REJECTED'
    ) then raise exception 'Jadwal % sudah masuk payroll dan tidak boleh dihapus.',v_id; end if;
  end loop;

  perform set_config('app.work_schedule_change_reason',btrim(p_reason),true);
  foreach v_id in array p_schedule_ids loop
    delete from public.work_schedules where id=v_id;
    v_deleted:=v_deleted+1;
  end loop;
  return jsonb_build_object('success',true,'deleted_count',v_deleted);
end;
$$;
revoke all on function public.delete_legacy_work_schedules_safely(uuid[],text) from public;
grant execute on function public.delete_legacy_work_schedules_safely(uuid[],text) to authenticated;

create or replace function public.delete_legacy_work_schedule_safely(p_schedule_id uuid,p_reason text)
returns jsonb
language sql
security invoker
set search_path = public
as $$
  select public.delete_legacy_work_schedules_safely(array[p_schedule_id],p_reason);
$$;
revoke all on function public.delete_legacy_work_schedule_safely(uuid,text) from public;
grant execute on function public.delete_legacy_work_schedule_safely(uuid,text) to authenticated;

-- Keep fingerprint OFF approval in the same audit stream as every other
-- schedule update. Rejection records the decision without changing the schedule.
create or replace function public.review_fingerprint_off_day(
  p_employee_id uuid,
  p_work_date date,
  p_decision text,
  p_source_from date,
  p_source_to date,
  p_review_note text,
  p_detected_log_count integer default 0
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_schedule_id uuid;
  v_schedule_batch_id uuid;
  v_review_id uuid;
  v_status text;
  v_employee_npk text;
begin
  if v_user is null or not public.is_hr_admin() then
    raise exception 'Hanya HRD dan SUPER_ADMIN yang dapat memutuskan kandidat OFF.';
  end if;
  if p_decision is null or p_decision not in ('APPROVED','REJECTED') then raise exception 'Keputusan tidak valid.'; end if;
  if p_source_to<p_source_from or p_work_date<p_source_from or p_work_date>p_source_to then
    raise exception 'Rentang deteksi tidak valid.';
  end if;
  if nullif(trim(p_review_note),'') is null then raise exception 'Catatan pemeriksaan HRD wajib diisi.'; end if;

  select ws.id,ws.schedule_status,ws.batch_id
    into v_schedule_id,v_status,v_schedule_batch_id
  from public.work_schedules ws
  where ws.employee_id=p_employee_id and ws.work_date=p_work_date
  for update;
  if v_schedule_id is null or v_status<>'SCHEDULED' then
    raise exception 'Jadwal berubah. Kandidat hanya dapat diproses jika jadwal saat ini SCHEDULED.';
  end if;
  select e.npk into v_employee_npk from public.employees e where e.id=p_employee_id;

  if p_decision='APPROVED' then
    if exists(
      select 1 from public.attendance_raw_logs l
      join public.fingerprint_employee_mappings m
        on m.source_device='SOLUTION'
       and m.device_user_id=coalesce(nullif(trim(l.device_user_id),''),nullif(trim(l.raw_payload->>'no_id'),''))
       and m.employee_id=p_employee_id
       and m.effective_from<=(l.scan_at at time zone 'Asia/Jakarta')::date
       and (m.effective_to is null or m.effective_to>=(l.scan_at at time zone 'Asia/Jakarta')::date)
      where (l.scan_at at time zone 'Asia/Jakarta')::date=p_work_date
        and (l.npk is null or trim(l.npk)=trim(v_employee_npk))
    ) then raise exception 'Fingerprint ditemukan untuk karyawan pada tanggal ini. Jalankan deteksi ulang.'; end if;

    perform set_config('app.work_schedule_change_reason','OFF disetujui HRD: '||trim(p_review_note),true);
    if v_schedule_batch_id is not null then
      perform set_config('app.work_schedule_change_batch_id',v_schedule_batch_id::text,true);
    end if;
    update public.work_schedules
      set schedule_status='DAY_OFF',shift_id=null,
          notes=concat_ws(' — ',nullif(notes,''),'OFF disetujui HRD: '||trim(p_review_note))
    where id=v_schedule_id and schedule_status='SCHEDULED';
  end if;

  insert into public.fingerprint_off_day_reviews(
    employee_id,work_date,status,detected_log_count,source_from,source_to,
    review_note,reviewed_by,reviewed_at,updated_at
  ) values(
    p_employee_id,p_work_date,p_decision,greatest(coalesce(p_detected_log_count,0),0),
    p_source_from,p_source_to,trim(p_review_note),v_user,now(),now()
  ) on conflict(employee_id,work_date) do update set
    status=excluded.status,detected_log_count=excluded.detected_log_count,
    source_from=excluded.source_from,source_to=excluded.source_to,
    review_note=excluded.review_note,reviewed_by=excluded.reviewed_by,
    reviewed_at=now(),updated_at=now()
  returning id into v_review_id;
  return v_review_id;
end;
$$;
revoke all on function public.review_fingerprint_off_day(uuid,date,text,date,date,text,integer) from public;
grant execute on function public.review_fingerprint_off_day(uuid,date,text,date,date,text,integer) to authenticated;

-- Multi-row fingerprint OFF decisions are all-or-nothing.
create or replace function public.review_fingerprint_off_days(
  p_reviews jsonb,
  p_decision text,
  p_source_from date,
  p_source_to date,
  p_review_note text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item jsonb;
  v_count integer := 0;
begin
  if auth.uid() is null or not public.is_hr_admin() then
    raise exception 'Hanya HRD dan SUPER_ADMIN yang dapat memutuskan kandidat OFF.';
  end if;
  if jsonb_typeof(p_reviews) is distinct from 'array' then
    raise exception 'Daftar pemeriksaan OFF tidak valid.';
  end if;
  if jsonb_array_length(p_reviews)=0 then
    raise exception 'Daftar pemeriksaan OFF kosong.';
  end if;
  if jsonb_array_length(p_reviews)>2000 then
    raise exception 'Maksimal 2.000 keputusan OFF dalam satu transaksi.';
  end if;
  if p_decision is null or p_decision not in ('APPROVED','REJECTED') then raise exception 'Keputusan tidak valid.'; end if;
  if length(btrim(coalesce(p_review_note,'')))=0 then raise exception 'Catatan pemeriksaan HRD wajib diisi.'; end if;
  for v_item in select value from jsonb_array_elements(p_reviews) loop
    perform public.review_fingerprint_off_day(
      nullif(v_item->>'employee_id','')::uuid,
      nullif(v_item->>'work_date','')::date,
      p_decision,p_source_from,p_source_to,p_review_note,
      coalesce((v_item->>'detected_log_count')::integer,0)
    );
    v_count:=v_count+1;
  end loop;
  return jsonb_build_object('success',true,'processed',v_count,'decision',p_decision);
end;
$$;
revoke all on function public.review_fingerprint_off_days(jsonb,text,date,date,text) from public;
grant execute on function public.review_fingerprint_off_days(jsonb,text,date,date,text) to authenticated;

-- Batch revisions may target rows owned by the batch or previously UPDATED
-- through that batch. Pure REFERENCED rows remain read-only.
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
  v_seen uuid[] := array[]::uuid[];
  v_schedule_id uuid;
begin
  if v_actor is null or not public.is_hr_admin() then
    raise exception 'Akses hanya untuk HRD atau Super Admin.';
  end if;
  if length(btrim(coalesce(p_reason,'')))<5 then
    raise exception 'Alasan revisi wajib diisi minimal 5 karakter.';
  end if;
  if jsonb_typeof(p_changes) is distinct from 'array' then
    raise exception 'Daftar revisi tidak valid.';
  end if;
  if jsonb_array_length(p_changes)=0 then
    raise exception 'Pilih minimal satu jadwal untuk direvisi.';
  end if;

  select * into v_batch from public.work_schedule_batches where id=p_batch_id for update;
  if not found then raise exception 'Batch jadwal tidak ditemukan.'; end if;
  if v_batch.status='CANCELLED' then raise exception 'Batch yang sudah dibatalkan tidak dapat direvisi.'; end if;

  for v_change in select value from jsonb_array_elements(p_changes) loop
    v_schedule_id:=nullif(v_change->>'id','')::uuid;
    if v_schedule_id is null or v_schedule_id=any(v_seen) then
      raise exception 'ID jadwal kosong atau duplikat pada payload revisi.';
    end if;
    v_seen:=array_append(v_seen,v_schedule_id);

    select * into v_schedule from public.work_schedules ws
    where ws.id=v_schedule_id
      and (
        ws.batch_id=p_batch_id
        or exists(
          select 1 from public.work_schedule_batch_items bi
          where bi.batch_id=p_batch_id and bi.work_schedule_id=ws.id
            and bi.action in ('CREATED','UPDATED','RECOVERED')
        )
      )
    for update;
    if not found then
      raise exception 'Jadwal % bukan milik atau hasil perubahan batch ini. Referensi murni tidak dapat direvisi.',v_schedule_id;
    end if;

    v_status:=v_change->>'schedule_status';
    if v_status is null or v_status not in ('SCHEDULED','DAY_OFF','HOLIDAY') then
      raise exception 'Status jadwal tidak valid.';
    end if;
    v_shift_id:=nullif(v_change->>'shift_id','')::uuid;
    if v_status='SCHEDULED' and v_shift_id is null then
      raise exception 'Jadwal KERJA harus memiliki shift.';
    end if;
    if v_status<>'SCHEDULED' then v_shift_id:=null; end if;
    if v_shift_id is not null and not exists(select 1 from public.shifts where id=v_shift_id and is_active=true) then
      raise exception 'Shift tidak aktif atau tidak ditemukan.';
    end if;
    if exists(select 1 from public.attendance_records ar
      where ar.work_schedule_id=v_schedule_id and ar.verification_status in ('VERIFIED','LOCKED')) then
      raise exception 'Jadwal % memiliki absensi VERIFIED/LOCKED dan tidak dapat direvisi.',v_schedule_id;
    end if;
  end loop;

  select count(distinct pd.id) into v_locked_payroll
  from public.payroll_details pd
  join public.payroll_runs pr on pr.id=pd.payroll_run_id
  join public.payroll_periods pp on pp.id=pr.payroll_period_id
  where pr.status<>'REJECTED'
    and exists(
      select 1 from public.work_schedules ws
      where ws.id=any(v_seen) and ws.employee_id=pd.employee_id
        and ws.work_date between pp.start_date and pp.end_date
    );
  if v_locked_payroll>0 then
    raise exception 'Revisi ditolak: terdapat % rincian payroll yang harus dikoreksi melalui adjustment payroll.',v_locked_payroll;
  end if;

  select count(distinct ot.id) into v_approved_overtime
  from public.overtime_records ot
  where ot.status in ('APPROVED','PAID')
    and exists(
      select 1 from public.work_schedules ws
      where ws.id=any(v_seen)
        and (ot.source_work_schedule_id=ws.id or (ot.employee_id=ws.employee_id and ot.work_date=ws.work_date))
    );
  if v_approved_overtime>0 then
    raise exception 'Revisi ditolak: terdapat % transaksi lembur APPROVED/PAID.',v_approved_overtime;
  end if;

  perform set_config('app.work_schedule_change_reason',btrim(p_reason),true);
  perform set_config('app.work_schedule_change_batch_id',p_batch_id::text,true);
  for v_change in select value from jsonb_array_elements(p_changes) loop
    v_schedule_id:=(v_change->>'id')::uuid;
    v_status:=v_change->>'schedule_status';
    v_shift_id:=case when v_status='SCHEDULED' then nullif(v_change->>'shift_id','')::uuid else null end;
    update public.work_schedules
      set schedule_status=v_status,shift_id=v_shift_id,
          notes=concat_ws(E'\n',nullif(notes,''),'Revisi batch ',v_batch.batch_code,': ',btrim(p_reason))
    where id=v_schedule_id;
    v_updated:=v_updated+1;
  end loop;

  update public.work_schedule_batches
    set status='REVISED',total_updated=coalesce(total_updated,0)+v_updated,updated_at=now()
  where id=p_batch_id;

  insert into public.audit_logs(actor_id,action,entity_table,entity_id,before_data,after_data)
  values(
    v_actor,'WORK_SCHEDULE_BATCH_REVISED','work_schedule_batches',p_batch_id,
    to_jsonb(v_batch),
    to_jsonb(v_batch)||jsonb_build_object(
      'status','REVISED','updated_at',now(),'changed_rows',v_updated,'reason',btrim(p_reason)
    )
  );

  return jsonb_build_object(
    'success',true,'updated_rows',v_updated,
    'history_preserved',true,'origin_batch_preserved',true,'reason',btrim(p_reason)
  );
end;
$$;
revoke all on function public.revise_work_schedule_batch(uuid,jsonb,text) from public;
grant execute on function public.revise_work_schedule_batch(uuid,jsonb,text) to authenticated;
