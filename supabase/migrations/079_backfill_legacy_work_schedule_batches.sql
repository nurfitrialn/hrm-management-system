-- Migration 079: backfill legacy work schedules into batch history.
-- Group legacy rows by their original creation transaction timestamp and owner,
-- department, placement and position. This preserves reliable historical grouping
-- without merging unrelated schedule operations from the same calendar day.
-- Existing work_schedules rows and their schedule values are not modified.

do $$
begin
  if to_regclass('public.work_schedule_batches') is null then
    raise exception 'work_schedule_batches is missing. Apply migration 078_work_schedule_batches.sql first.';
  end if;
end $$;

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
    (
      substr(md5(concat_ws('|',
        coalesce(ws.created_by::text, ''),
        extract(epoch from ws.created_at)::text,
        coalesce(e.department_id::text, ''),
        coalesce(e.placement, ''),
        coalesce(e.position_id::text, '')
      )), 1, 8) || '-' ||
      substr(md5(concat_ws('|',
        coalesce(ws.created_by::text, ''),
        extract(epoch from ws.created_at)::text,
        coalesce(e.department_id::text, ''),
        coalesce(e.placement, ''),
        coalesce(e.position_id::text, '')
      )), 9, 4) || '-' ||
      substr(md5(concat_ws('|',
        coalesce(ws.created_by::text, ''),
        extract(epoch from ws.created_at)::text,
        coalesce(e.department_id::text, ''),
        coalesce(e.placement, ''),
        coalesce(e.position_id::text, '')
      )), 13, 4) || '-' ||
      substr(md5(concat_ws('|',
        coalesce(ws.created_by::text, ''),
        extract(epoch from ws.created_at)::text,
        coalesce(e.department_id::text, ''),
        coalesce(e.placement, ''),
        coalesce(e.position_id::text, '')
      )), 17, 4) || '-' ||
      substr(md5(concat_ws('|',
        coalesce(ws.created_by::text, ''),
        extract(epoch from ws.created_at)::text,
        coalesce(e.department_id::text, ''),
        coalesce(e.placement, ''),
        coalesce(e.position_id::text, '')
      )), 21, 12)
    )::uuid as legacy_batch_id,
    'LEGACY-' || upper(substr(md5(concat_ws('|',
      coalesce(ws.created_by::text, ''),
      extract(epoch from ws.created_at)::text,
      coalesce(e.department_id::text, ''),
      coalesce(e.placement, ''),
      coalesce(e.position_id::text, '')
    )), 1, 12)) as legacy_batch_code
  from public.work_schedules ws
  join public.employees e on e.id = ws.employee_id
  where ws.batch_id is null
  group by ws.created_at, ws.created_by, e.department_id, e.placement, e.position_id
)
insert into public.work_schedule_batches (
  id, batch_code, department_id, location_label, position_id,
  start_date, end_date, schedule_pattern,
  total_employees, total_created, total_skipped,
  status, created_by, created_at
)
select
  g.legacy_batch_id,
  g.legacy_batch_code,
  g.department_id,
  coalesce(nullif(trim(g.placement), ''), 'Lokasi tidak tercatat'),
  g.position_id,
  g.start_date,
  g.end_date,
  'LEGACY / RIWAYAT JADWAL LAMA',
  g.total_employees,
  g.total_created,
  0,
  'ACTIVE',
  g.created_by,
  g.created_at
from legacy_groups g
on conflict (id) do nothing;

-- Attach each legacy schedule to its deterministic historical batch.
with legacy_groups as (
  select
    ws.created_at,
    ws.created_by,
    e.department_id,
    e.placement,
    e.position_id,
    (
      substr(md5(concat_ws('|',
        coalesce(ws.created_by::text, ''),
        extract(epoch from ws.created_at)::text,
        coalesce(e.department_id::text, ''),
        coalesce(e.placement, ''),
        coalesce(e.position_id::text, '')
      )), 1, 8) || '-' ||
      substr(md5(concat_ws('|',
        coalesce(ws.created_by::text, ''),
        extract(epoch from ws.created_at)::text,
        coalesce(e.department_id::text, ''),
        coalesce(e.placement, ''),
        coalesce(e.position_id::text, '')
      )), 9, 4) || '-' ||
      substr(md5(concat_ws('|',
        coalesce(ws.created_by::text, ''),
        extract(epoch from ws.created_at)::text,
        coalesce(e.department_id::text, ''),
        coalesce(e.placement, ''),
        coalesce(e.position_id::text, '')
      )), 13, 4) || '-' ||
      substr(md5(concat_ws('|',
        coalesce(ws.created_by::text, ''),
        extract(epoch from ws.created_at)::text,
        coalesce(e.department_id::text, ''),
        coalesce(e.placement, ''),
        coalesce(e.position_id::text, '')
      )), 17, 4) || '-' ||
      substr(md5(concat_ws('|',
        coalesce(ws.created_by::text, ''),
        extract(epoch from ws.created_at)::text,
        coalesce(e.department_id::text, ''),
        coalesce(e.placement, ''),
        coalesce(e.position_id::text, '')
      )), 21, 12)
    )::uuid as legacy_batch_id
  from public.work_schedules ws
  join public.employees e on e.id = ws.employee_id
  where ws.batch_id is null
  group by ws.created_at, ws.created_by, e.department_id, e.placement, e.position_id
)
update public.work_schedules ws
set batch_id = g.legacy_batch_id
from public.employees e
join legacy_groups g
  on g.created_at = ws.created_at
 and g.created_by is not distinct from ws.created_by
 and g.department_id is not distinct from e.department_id
 and g.placement is not distinct from e.placement
 and g.position_id is not distinct from e.position_id
where e.id = ws.employee_id
  and ws.batch_id is null;

-- Historical batches are read-only through the existing HRD/SUPER_ADMIN RLS policy.
