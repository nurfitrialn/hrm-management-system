-- READ-ONLY staging verification for Migration 083.
-- Run only in the isolated Supabase STAGING project, never production.
-- These queries do not execute or preview a reset. Use the app Preview button
-- while signed in as SUPER_ADMIN to exercise preview_warehouse_operational_reset().

-- 1) Migration history (adjust schema/table only if this project uses a custom history schema).
select version, name
from supabase_migrations.schema_migrations
where version like '%083%'
order by version desc;

-- 2) RPC presence and EXECUTE grants.
select p.proname, pg_get_function_identity_arguments(p.oid) as arguments,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_can_execute,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anon_can_execute,
       has_function_privilege('public', p.oid, 'EXECUTE') as public_can_execute
from pg_proc p
join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public'
  and p.proname in ('preview_warehouse_operational_reset','execute_warehouse_operational_reset',
                    'cancel_work_schedule_batch','get_work_schedule_batch_dependencies');

-- 3) Warehouse operational counts for the fixed date range.
with warehouse as (
  select e.id
  from public.employees e
  join public.departments d on d.id=e.department_id
  where upper(trim(d.name))='WAREHOUSE'
)
select 'work_schedules' as source, count(*)::bigint as rows
from public.work_schedules ws join warehouse w on w.id=ws.employee_id
where ws.work_date between date '2026-11-01' and date '2026-12-31'
union all
select 'DAY_OFF',count(*) from public.work_schedules ws join warehouse w on w.id=ws.employee_id
where ws.work_date between date '2026-11-01' and date '2026-12-31' and ws.schedule_status='DAY_OFF'
union all
select 'HOLIDAY',count(*) from public.work_schedules ws join warehouse w on w.id=ws.employee_id
where ws.work_date between date '2026-11-01' and date '2026-12-31' and ws.schedule_status='HOLIDAY'
union all
select 'attendance_records',count(*) from public.attendance_records ar join warehouse w on w.id=ar.employee_id
where ar.attendance_date between date '2026-11-01' and date '2026-12-31'
union all
select 'overtime_records',count(*) from public.overtime_records ot join warehouse w on w.id=ot.employee_id
where ot.work_date between date '2026-11-01' and date '2026-12-31'
union all
select 'fingerprint_off_day_reviews',count(*) from public.fingerprint_off_day_reviews fr join warehouse w on w.id=fr.employee_id
where fr.work_date between date '2026-11-01' and date '2026-12-31';

-- 4) Schedule batches that are mixed or unbatched. Both must be zero for a complete reset.
with warehouse_schedules as (
  select ws.* from public.work_schedules ws
  join public.employees e on e.id=ws.employee_id
  join public.departments d on d.id=e.department_id
  where upper(trim(d.name))='WAREHOUSE'
    and ws.work_date between date '2026-11-01' and date '2026-12-31'
)
select 'unbatched_warehouse_schedules' as check_name,count(*)::bigint as rows
from warehouse_schedules where batch_id is null
union all
select 'mixed_schedule_batches',count(distinct target.batch_id)
from warehouse_schedules target
where target.batch_id is not null
  and exists(select 1 from public.work_schedules other
    where other.batch_id=target.batch_id
      and (other.work_date not between date '2026-11-01' and date '2026-12-31'
        or not exists(select 1 from public.employees oe join public.departments od on od.id=oe.department_id
          where oe.id=other.employee_id and upper(trim(od.name))='WAREHOUSE')));

-- 5) Mixed fingerprint import batches. Both counts must be zero for a complete reset.
with import_stats as (
  select r.import_id,
    count(*) filter(where exists(select 1 from public.employees e join public.departments d on d.id=e.department_id
      where e.npk=r.npk and upper(trim(d.name))='WAREHOUSE'
        and (r.scan_at at time zone 'Asia/Jakarta')::date between date '2026-11-01' and date '2026-12-31')) as target_rows,
    count(*) as total_rows
  from public.attendance_raw_logs r group by r.import_id
)
select count(*) filter(where target_rows>0 and target_rows=total_rows) as fully_scoped_imports,
       count(*) filter(where target_rows>0 and target_rows<>total_rows) as mixed_imports
from import_stats;

-- 6) Payroll audit: all Warehouse details in any payroll period intersecting the target dates.
-- Any non-REJECTED run, final period, or payment evidence blocks reset.
select pp.period_code,pp.start_date,pp.end_date,pp.status as period_status,
       pr.id as payroll_run_id,pr.status as run_status,
       count(pd.id) as warehouse_details,
       pr.payment_reference,pr.payment_recorded_at,pr.payment_recorded_by
from public.payroll_details pd
join public.employees e on e.id=pd.employee_id
join public.departments d on d.id=e.department_id
join public.payroll_runs pr on pr.id=pd.payroll_run_id
join public.payroll_periods pp on pp.id=pr.payroll_period_id
where upper(trim(d.name))='WAREHOUSE'
  and pp.start_date<=date '2026-12-31' and pp.end_date>=date '2026-11-01'
group by pp.period_code,pp.start_date,pp.end_date,pp.status,pr.id,pr.status,
         pr.payment_reference,pr.payment_recorded_at,pr.payment_recorded_by
order by pp.start_date,pr.run_number;

-- 7) Confirm schedule audit is populated for any prior revisions/deletions.
select count(*) as warehouse_schedule_audit_rows
from public.work_schedule_audit_logs a
join public.employees e on e.id=a.employee_id
join public.departments d on d.id=e.department_id
where upper(trim(d.name))='WAREHOUSE'
  and a.work_date between date '2026-11-01' and date '2026-12-31';
