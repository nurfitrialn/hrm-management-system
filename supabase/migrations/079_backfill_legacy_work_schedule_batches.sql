-- Migration 079: backfill legacy work schedules into batch history.
-- Legacy rows are grouped by their original created_at transaction timestamp,
-- creator, department, placement and position. No schedule values are changed.

do $$
begin
  if to_regclass('public.work_schedule_batches') is null then
    raise exception 'work_schedule_batches is missing. Apply migration 078_work_schedule_batches.sql first.';
  end if;
end $$;

-- Deterministic group key makes this migration safe to run more than once.
with legacy_groups as (
  select
    ws.created_at,
    ws.created_by,
    e.department_id,
    e.placement,
    e.position_id,
    min(ws.work_date) as start_date,
    max(ws.work_date) as end_date,
    count(*)::integer as total_created,
    count(distinct ws.employee_id)::integer as total_employees,
    md5(concat_ws('|',
      coalesce(ws.created_by::text, ''),
      extract(epoch from ws.created_at)::text,
      coalesce(e.department_id::text, ''),
      coalesce(e.placement, ''),
      coalesce(e.position_id::text, '')
    )) as group_hash
  from public.work_schedules ws
  join public.employees e on e.id = ws.employee_id
  where ws.batch_id is null
  group by ws.created_at, ws.created_by, e.department_id, e.placement, e.position_id
),
prepared as (
  select *,
    (substr(group_hash,1,8)||'-'||substr(group_hash,9,4)||'-'||substr(group_hash,13,4)||'-'||substr(group_hash,17,4)||'-'||substr(group_hash,21,12))::uuid as batch_id
  from legacy_groups
)
insert into public.work_schedule_batches (
  id, batch_code, department_id, location_label, position_id,
  start_date, end_date, schedule_pattern,
  total_employees, total_created, total_skipped,
  status, created_by, created_at
)
select
  p.batch_id,
  'LEGACY-' || upper(substr(p.group_hash,1,12)),
  p.department_id,
  coalesce(nullif(trim(p.placement), ''), 'Lokasi tidak tercatat'),
  p.position_id,
  p.start_date,
  p.end_date,
  'LEGACY / RIWAYAT JADWAL LAMA',
  p.total_employees,
  p.total_created,
  0,
  'ACTIVE',
  p.created_by,
  p.created_at
from prepared p
on conflict (id) do nothing;

-- Attach every previously unbatched schedule to its historical group.
with legacy_groups as (
  select
    ws.created_at,
    ws.created_by,
    e.department_id,
    e.placement,
    e.position_id,
    md5(concat_ws('|',
      coalesce(ws.created_by::text, ''),
      extract(epoch from ws.created_at)::text,
      coalesce(e.department_id::text, ''),
      coalesce(e.placement, ''),
      coalesce(e.position_id::text, '')
    )) as group_hash
  from public.work_schedules ws
  join public.employees e on e.id = ws.employee_id
  where ws.batch_id is null
  group by ws.created_at, ws.created_by, e.department_id, e.placement, e.position_id
),
prepared as (
  select *,
    (substr(group_hash,1,8)||'-'||substr(group_hash,9,4)||'-'||substr(group_hash,13,4)||'-'||substr(group_hash,17,4)||'-'||substr(group_hash,21,12))::uuid as batch_id
  from legacy_groups
)
update public.work_schedules ws
set batch_id = p.batch_id
from public.employees e, prepared p
where e.id = ws.employee_id
  and p.created_at = ws.created_at
  and p.created_by is not distinct from ws.created_by
  and p.department_id is not distinct from e.department_id
  and p.placement is not distinct from e.placement
  and p.position_id is not distinct from e.position_id
  and ws.batch_id is null;

-- Existing HRD/SUPER_ADMIN RLS on work_schedule_batches remains in force.
