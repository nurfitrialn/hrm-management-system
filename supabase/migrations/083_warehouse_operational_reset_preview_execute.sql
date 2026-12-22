-- Warehouse operational reset: Nov-Dec 2026.
-- Installing this migration only creates read-only preview and guarded execution RPCs.
-- It does not execute a reset. Payroll snapshots and mixed source batches are retained.

create or replace function public.preview_warehouse_operational_reset()
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_role text;
  v_result jsonb;
begin
  select role into v_role from public.user_profiles
   where id=auth.uid() and is_active=true;
  if v_role is distinct from 'SUPER_ADMIN' then
    raise exception 'Hanya SUPER_ADMIN yang dapat melihat preview reset Warehouse.';
  end if;

  with wh as (
    select e.id from public.employees e
    join public.departments d on d.id=e.department_id
    where upper(trim(d.name))='WAREHOUSE'
  ),
  schedules as (
    select ws.* from public.work_schedules ws join wh on wh.id=ws.employee_id
    where ws.work_date between date '2026-11-01' and date '2026-12-31'
  ),
  attendance as (
    select ar.* from public.attendance_records ar join wh on wh.id=ar.employee_id
    where ar.attendance_date between date '2026-11-01' and date '2026-12-31'
  ),
  overtime as (
    select o.* from public.overtime_records o join wh on wh.id=o.employee_id
    where o.work_date between date '2026-11-01' and date '2026-12-31'
  ),
  raw_logs as (
    select r.* from public.attendance_raw_logs r
    join public.employees e on e.npk=r.npk
    join wh on wh.id=e.id
    where (r.scan_at at time zone 'Asia/Jakarta')::date between date '2026-11-01' and date '2026-12-31'
  ),
  import_stats as (
    select r.import_id,
      count(*) filter(where exists(
        select 1 from public.employees e join public.departments d on d.id=e.department_id
        where e.npk=r.npk and upper(trim(d.name))='WAREHOUSE'
          and (r.scan_at at time zone 'Asia/Jakarta')::date between date '2026-11-01' and date '2026-12-31'
      )) as target_rows,
      count(*) as total_rows
    from public.attendance_raw_logs r group by r.import_id
  ),
  schedule_batch_stats as (
    select ws.batch_id,
      count(*) as total_rows,
      count(*) filter(where exists(
        select 1 from public.employees e join public.departments d on d.id=e.department_id
        where e.id=ws.employee_id and upper(trim(d.name))='WAREHOUSE'
          and ws.work_date between date '2026-11-01' and date '2026-12-31'
      )) as target_rows
    from public.work_schedules ws
    where ws.batch_id in(select batch_id from schedules where batch_id is not null)
    group by ws.batch_id
  )
  select jsonb_build_object(
    'department','WAREHOUSE','date_from','2026-11-01','date_to','2026-12-31','read_only',true,
    'counts',jsonb_build_object(
      'work_schedules',(select count(*) from schedules),
      'day_off',(select count(*) from schedules where schedule_status='DAY_OFF'),
      'holiday',(select count(*) from schedules where schedule_status='HOLIDAY'),
      'attendance_records',(select count(*) from attendance),
      'overtime_by_status',(select coalesce(jsonb_object_agg(status,cnt),'{}'::jsonb) from(select status,count(*) cnt from overtime group by status)x),
      'raw_fingerprint_logs',(select count(*) from raw_logs),
      'fully_scoped_import_batches',(select count(*) from import_stats where target_rows=total_rows and total_rows>0),
      'mixed_or_shared_import_batches',(select count(*) from import_stats where target_rows>0 and target_rows<>total_rows),
      'schedule_batches_fully_scoped',(select count(*) from schedule_batch_stats where target_rows=total_rows),
      'schedule_batches_mixed_scope',(select count(*) from schedule_batch_stats where target_rows<>total_rows),
      'payroll_details_in_intersecting_periods',(select count(*) from public.payroll_details pd
        join wh on wh.id=pd.employee_id join public.payroll_runs pr on pr.id=pd.payroll_run_id
        join public.payroll_periods pp on pp.id=pr.payroll_period_id
        where pp.start_date<=date '2026-12-31' and pp.end_date>=date '2026-11-01'),
      'finalized_payroll_runs',(select count(distinct pr.id) from public.payroll_details pd
        join wh on wh.id=pd.employee_id join public.payroll_runs pr on pr.id=pd.payroll_run_id
        join public.payroll_periods pp on pp.id=pr.payroll_period_id
        where pp.start_date<=date '2026-12-31' and pp.end_date>=date '2026-11-01'
          and (pr.status in('APPROVED','PAID','CLOSED') or pp.status in('APPROVED','PAID','CLOSED')))
    ),
    'exclusions',jsonb_build_array(
      'Payroll runs, details, line items and payslips are not deleted or modified.',
      'Mixed/shared fingerprint imports are retained in full.',
      'Schedule batches are not deleted or cancelled by this reset; schedule rows remain until safe batch correction is separately approved.',
      'Rows with unresolved employee/department identity are excluded.',
      'Fingerprint mapping and employee master records are retained.'
    ),
    'payroll_note','Payroll cycle is 29-28. Review 2026-10-29..2026-11-28, 2026-11-29..2026-12-28, and 2026-12-29..2027-01-28 manually. Payroll snapshots are retained.'
  ) into v_result;

  return v_result;
end;
$$;

create or replace function public.execute_warehouse_operational_reset(p_confirm_scope text)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor uuid:=auth.uid();
  v_role text;
  v_overtime bigint:=0;
  v_attendance bigint:=0;
  v_decisions bigint:=0;
  v_corrections bigint:=0;
  v_raw bigint:=0;
begin
  select role into v_role from public.user_profiles
   where id=v_actor and is_active=true;
  if v_role is distinct from 'SUPER_ADMIN' then
    raise exception 'Hanya SUPER_ADMIN yang dapat mengeksekusi reset Warehouse.';
  end if;
  if p_confirm_scope is distinct from 'RESET-WAREHOUSE-2026-11-01-2026-12-31' then
    raise exception 'Token konfirmasi reset tidak valid.';
  end if;

  perform pg_advisory_xact_lock(hashtext('warehouse-operational-reset-2026-11-01-2026-12-31'));

  -- Do not modify operational data if related snapshots are finalized.
  if exists(
    select 1 from public.payroll_details pd
    join public.employees e on e.id=pd.employee_id
    join public.departments d on d.id=e.department_id
    join public.payroll_runs pr on pr.id=pd.payroll_run_id
    join public.payroll_periods pp on pp.id=pr.payroll_period_id
    where upper(trim(d.name))='WAREHOUSE'
      and pp.start_date<=date '2026-12-31' and pp.end_date>=date '2026-11-01'
      and (pr.status in('APPROVED','PAID','CLOSED') or pp.status in('APPROVED','PAID','CLOSED'))
  ) then
    raise exception 'Reset diblokir: payroll Warehouse pada periode terkait berstatus APPROVED/PAID/CLOSED. Rekonsiliasi payroll dahulu.';
  end if;

  -- The migration does not clear payroll drafts either: payroll runs are shared
  -- by employees/departments and contain period-level snapshots.
  -- Remove overtime rows first because some have FK references to raw fingerprint IDs.
  delete from public.overtime_records o
  using public.employees e, public.departments d
  where o.employee_id=e.id and e.department_id=d.id
    and upper(trim(d.name))='WAREHOUSE'
    and o.work_date between date '2026-11-01' and date '2026-12-31';
  get diagnostics v_overtime=row_count;

  delete from public.plant1_absence_decisions p
  using public.employees e, public.departments d
  where p.employee_id=e.id and e.department_id=d.id
    and upper(trim(d.name))='WAREHOUSE'
    and p.work_date between date '2026-11-01' and date '2026-12-31';
  get diagnostics v_decisions=row_count;

  delete from public.attendance_records ar
  using public.employees e, public.departments d
  where ar.employee_id=e.id and e.department_id=d.id
    and upper(trim(d.name))='WAREHOUSE'
    and ar.attendance_date between date '2026-11-01' and date '2026-12-31';
  get diagnostics v_attendance=row_count;

  -- Only imports consisting entirely of in-range Warehouse scans can be touched.
  -- Preserve mixed imports and any raw row with ambiguous owner/date.
  with eligible as (
    select r.import_id
    from public.attendance_raw_logs r
    group by r.import_id
    having bool_and(
      exists(select 1 from public.employees e join public.departments d on d.id=e.department_id
        where e.npk=r.npk and upper(trim(d.name))='WAREHOUSE')
      and (r.scan_at at time zone 'Asia/Jakarta')::date
        between date '2026-11-01' and date '2026-12-31'
    )
  )
  delete from public.attendance_import_corrections c
  where c.import_id in(select import_id from eligible);
  get diagnostics v_corrections=row_count;

  with eligible as (
    select r.import_id
    from public.attendance_raw_logs r
    group by r.import_id
    having bool_and(
      exists(select 1 from public.employees e join public.departments d on d.id=e.department_id
        where e.npk=r.npk and upper(trim(d.name))='WAREHOUSE')
      and (r.scan_at at time zone 'Asia/Jakarta')::date
        between date '2026-11-01' and date '2026-12-31'
    )
  )
  delete from public.attendance_raw_logs r
  where r.import_id in(select import_id from eligible);
  get diagnostics v_raw=row_count;

  -- Parent import metadata may have other FK/audit references. Retain it as history.

  -- Preserve work_schedules and batch history. Migration 081 deliberately protects
  -- schedules referenced by attendance/overtime/payroll. Replanning is done after
  -- transaction reset using the existing schedule UI and revision/cancellation RPCs.

  insert into public.audit_logs(actor_id,action,entity_table,before_data,after_data)
  values(v_actor,'RESET_WAREHOUSE_OPERATIONAL_DATA','warehouse_operational_reset',
    jsonb_build_object('department','WAREHOUSE','date_from','2026-11-01','date_to','2026-12-31'),
    jsonb_build_object('overtime_records',v_overtime,'attendance_records',v_attendance,
      'plant1_absence_decisions',v_decisions,'attendance_import_corrections',v_corrections,
      'attendance_raw_logs',v_raw,'work_schedules_deleted',false,'schedule_batches_deleted',false,
      'payroll_deleted',false,'completed_at',now()));

  return jsonb_build_object(
    'success',true,'department','WAREHOUSE','date_from','2026-11-01','date_to','2026-12-31',
    'deleted',jsonb_build_object('overtime_records',v_overtime,'attendance_records',v_attendance,
      'plant1_absence_decisions',v_decisions,'attendance_import_corrections',v_corrections,
      'attendance_raw_logs',v_raw),
    'retained',jsonb_build_object('work_schedules',true,'schedule_batches',true,
      'attendance_imports_metadata',true,'payroll',true,'employee_master',true,
      'fingerprint_mapping',true,'compensation',true)
  );
end;
$$;

revoke all on function public.preview_warehouse_operational_reset() from public;
revoke all on function public.execute_warehouse_operational_reset(text) from public;
grant execute on function public.preview_warehouse_operational_reset() to authenticated;
grant execute on function public.execute_warehouse_operational_reset(text) to authenticated;

-- Disable the unbounded legacy RPC installed by migration 082.
-- The UI no longer calls it; all future reset execution must use the scoped RPC above.
revoke all on function public.reset_department_overtime(text) from public;
revoke all on function public.reset_department_overtime(text) from authenticated;
