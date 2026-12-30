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
