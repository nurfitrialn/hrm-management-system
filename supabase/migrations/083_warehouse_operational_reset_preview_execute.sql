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
      'target_raw_logs_without_import_batch',(select count(*) from raw_logs where import_id is null),
      'schedule_batches_fully_scoped',(select count(*) from schedule_batch_stats where target_rows=total_rows),
      'schedule_batches_mixed_scope',(select count(*) from schedule_batch_stats where target_rows<>total_rows),
      'unbatched_warehouse_schedules',(select count(*) from schedules where batch_id is null),
      'schedule_external_attendance_references',(select count(*) from public.attendance_records ar
        join schedules ws on ws.id=ar.work_schedule_id
        where ar.attendance_date not between date '2026-11-01' and date '2026-12-31' or ar.employee_id<>ws.employee_id),
      'schedule_external_overtime_references',(select count(*) from public.overtime_records ot
        join schedules ws on ws.id=ot.source_work_schedule_id
        where ot.work_date not between date '2026-11-01' and date '2026-12-31' or ot.employee_id<>ws.employee_id),
      'raw_external_overtime_references',(select count(*) from public.overtime_records ot
        join raw_logs rl on rl.id=ot.source_fingerprint_in_log_id or rl.id=ot.source_fingerprint_out_log_id
        where ot.work_date not between date '2026-11-01' and date '2026-12-31'
          or not exists(select 1 from wh where wh.id=ot.employee_id)),
      'payroll_details_in_intersecting_periods',(select count(*) from public.payroll_details pd
        join wh on wh.id=pd.employee_id join public.payroll_runs pr on pr.id=pd.payroll_run_id
        join public.payroll_periods pp on pp.id=pr.payroll_period_id
        where pp.start_date<=date '2026-12-31' and pp.end_date>=date '2026-11-01'),
      'payroll_runs_by_status',(select coalesce(jsonb_object_agg(status,cnt),'{}'::jsonb) from(
        select pr.status,count(distinct pr.id) cnt from public.payroll_details pd
        join wh on wh.id=pd.employee_id join public.payroll_runs pr on pr.id=pd.payroll_run_id
        join public.payroll_periods pp on pp.id=pr.payroll_period_id
        where pp.start_date<=date '2026-12-31' and pp.end_date>=date '2026-11-01'
        group by pr.status)x),
      'payroll_runs_with_payment_evidence',(select count(distinct pr.id) from public.payroll_details pd
        join wh on wh.id=pd.employee_id join public.payroll_runs pr on pr.id=pd.payroll_run_id
        join public.payroll_periods pp on pp.id=pr.payroll_period_id
        where pp.start_date<=date '2026-12-31' and pp.end_date>=date '2026-11-01'
          and (nullif(btrim(pr.payment_reference),'') is not null or pr.payment_recorded_at is not null or pr.payment_recorded_by is not null)),
      'payroll_blocking_runs',(select count(distinct pr.id) from public.payroll_details pd
        join wh on wh.id=pd.employee_id join public.payroll_runs pr on pr.id=pd.payroll_run_id
        join public.payroll_periods pp on pp.id=pr.payroll_period_id
        where pp.start_date<=date '2026-12-31' and pp.end_date>=date '2026-11-01'
          and (pr.status<>'REJECTED' or pp.status in('APPROVED','PAID','CLOSED'))),
      'fingerprint_off_day_reviews',(select count(*) from public.fingerprint_off_day_reviews fr
        join wh on wh.id=fr.employee_id
        where fr.work_date between date '2026-11-01' and date '2026-12-31')
    ),
    'can_execute',(
      (select count(*) from import_stats where target_rows>0 and target_rows<>total_rows)=0
      and (select count(*) from raw_logs where import_id is null)=0
      and (select count(*) from schedule_batch_stats where target_rows<>total_rows)=0
      and (select count(*) from schedules where batch_id is null)=0
      and (select count(*) from public.attendance_records ar join schedules ws on ws.id=ar.work_schedule_id
        where ar.attendance_date not between date '2026-11-01' and date '2026-12-31' or ar.employee_id<>ws.employee_id)=0
      and (select count(*) from public.overtime_records ot join schedules ws on ws.id=ot.source_work_schedule_id
        where ot.work_date not between date '2026-11-01' and date '2026-12-31' or ot.employee_id<>ws.employee_id)=0
      and (select count(*) from public.overtime_records ot join raw_logs rl
        on rl.id=ot.source_fingerprint_in_log_id or rl.id=ot.source_fingerprint_out_log_id
        where ot.work_date not between date '2026-11-01' and date '2026-12-31'
          or not exists(select 1 from wh where wh.id=ot.employee_id))=0
      and (select count(*) from public.payroll_details pd join wh on wh.id=pd.employee_id
        join public.payroll_runs pr on pr.id=pd.payroll_run_id
        join public.payroll_periods pp on pp.id=pr.payroll_period_id
        where pp.start_date<=date '2026-12-31' and pp.end_date>=date '2026-11-01'
          and (pr.status<>'REJECTED' or pp.status in('APPROVED','PAID','CLOSED') or nullif(btrim(pr.payment_reference),'') is not null
            or pr.payment_recorded_at is not null or pr.payment_recorded_by is not null))=0
    ),
    'blocking_reasons',(
      select coalesce(jsonb_agg(reason),'[]'::jsonb) from (
        select 'Ada import fingerprint campuran/shared; data belum dapat dipastikan aman untuk reset menyeluruh.'::text reason
          where (select count(*) from import_stats where target_rows>0 and target_rows<>total_rows)>0
        union all
        select 'Ada raw fingerprint target tanpa import_id; baris ini tidak dapat dihapus dengan aman per batch.'::text
          where (select count(*) from raw_logs where import_id is null)>0
        union all
        select 'Ada batch jadwal yang mencakup departemen atau tanggal di luar scope.'::text
          where (select count(*) from schedule_batch_stats where target_rows<>total_rows)>0
        union all
        select 'Ada jadwal Warehouse tanpa batch; perlu audit dan pengelompokan terlebih dahulu.'::text
          where (select count(*) from schedules where batch_id is null)>0
        union all
        select 'Ada referensi absensi/lembur ke jadwal atau fingerprint di luar scope.'::text
          where (select count(*) from public.attendance_records ar join schedules ws on ws.id=ar.work_schedule_id
            where ar.attendance_date not between date '2026-11-01' and date '2026-12-31' or ar.employee_id<>ws.employee_id)>0
            or (select count(*) from public.overtime_records ot join schedules ws on ws.id=ot.source_work_schedule_id
              where ot.work_date not between date '2026-11-01' and date '2026-12-31' or ot.employee_id<>ws.employee_id)>0
            or (select count(*) from public.overtime_records ot join raw_logs rl
              on rl.id=ot.source_fingerprint_in_log_id or rl.id=ot.source_fingerprint_out_log_id
              where ot.work_date not between date '2026-11-01' and date '2026-12-31'
                or not exists(select 1 from wh where wh.id=ot.employee_id))>0
        union all
        select 'Ada payroll snapshot atau bukti pembayaran pada periode payroll yang beririsan.'::text
          where (select count(*) from public.payroll_details pd join wh on wh.id=pd.employee_id
            join public.payroll_runs pr on pr.id=pd.payroll_run_id
            join public.payroll_periods pp on pp.id=pr.payroll_period_id
            where pp.start_date<=date '2026-12-31' and pp.end_date>=date '2026-11-01'
              and (pr.status<>'REJECTED' or pp.status in('APPROVED','PAID','CLOSED')
                or nullif(btrim(pr.payment_reference),'') is not null
                or pr.payment_recorded_at is not null or pr.payment_recorded_by is not null))>0
      ) blockers
    ),
    'exclusions',jsonb_build_array(
      'Payroll runs, details, line items and payslips are never deleted or modified.',
      'Fingerprint mapping, employee master, compensation and policy data are retained.',
      'Schedule batch history is retained as CANCELLED; individual schedule rows are archived in work_schedule_audit_logs.'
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
  v_batch public.work_schedule_batches%rowtype;
  v_overtime bigint:=0;
  v_attendance bigint:=0;
  v_decisions bigint:=0;
  v_corrections bigint:=0;
  v_raw bigint:=0;
  v_off_reviews bigint:=0;
  v_schedules bigint:=0;
  v_batches bigint:=0;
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

  -- Stop before touching any operational table when the preview cannot prove
  -- complete, isolated Warehouse scope or when payroll snapshots/evidence exist.
  if exists(
    select 1 from public.attendance_raw_logs r
    join public.employees e on e.npk=r.npk
    join public.departments d on d.id=e.department_id
    where upper(trim(d.name))='WAREHOUSE'
      and (r.scan_at at time zone 'Asia/Jakarta')::date between date '2026-11-01' and date '2026-12-31'
      and r.import_id is null
  ) then raise exception 'Reset diblokir: terdapat raw fingerprint Warehouse tanpa import_id; data harus diaudit terlebih dahulu.'; end if;

  if exists(
    select 1 from public.attendance_raw_logs r
    group by r.import_id
    having bool_or(exists(select 1 from public.employees e join public.departments d on d.id=e.department_id
      where e.npk=r.npk and upper(trim(d.name))='WAREHOUSE'
        and (r.scan_at at time zone 'Asia/Jakarta')::date between date '2026-11-01' and date '2026-12-31'))
      and not bool_and(exists(select 1 from public.employees e join public.departments d on d.id=e.department_id
        where e.npk=r.npk and upper(trim(d.name))='WAREHOUSE')
        and (r.scan_at at time zone 'Asia/Jakarta')::date between date '2026-11-01' and date '2026-12-31'))
  ) then raise exception 'Reset diblokir: terdapat import fingerprint campuran/shared. Audit atau pisahkan batch terlebih dahulu.'; end if;

  if exists(
    select 1 from public.work_schedules ws
    join public.employees e on e.id=ws.employee_id
    join public.departments d on d.id=e.department_id
    where upper(trim(d.name))='WAREHOUSE'
      and ws.work_date between date '2026-11-01' and date '2026-12-31'
      and ws.batch_id is null
  ) then raise exception 'Reset diblokir: terdapat jadwal Warehouse tanpa batch. Audit jadwal legacy terlebih dahulu.'; end if;

  if exists(
    select 1 from public.attendance_records ar
    join public.work_schedules ws on ws.id=ar.work_schedule_id
    join public.employees e on e.id=ws.employee_id
    join public.departments d on d.id=e.department_id
    where upper(trim(d.name))='WAREHOUSE'
      and ws.work_date between date '2026-11-01' and date '2026-12-31'
      and (ar.attendance_date not between date '2026-11-01' and date '2026-12-31' or ar.employee_id<>ws.employee_id)
  ) then raise exception 'Reset diblokir: jadwal Warehouse memiliki referensi absensi di luar periode target.'; end if;

  if exists(
    select 1 from public.overtime_records ot
    join public.work_schedules ws on ws.id=ot.source_work_schedule_id
    join public.employees e on e.id=ws.employee_id
    join public.departments d on d.id=e.department_id
    where upper(trim(d.name))='WAREHOUSE'
      and ws.work_date between date '2026-11-01' and date '2026-12-31'
      and (ot.work_date not between date '2026-11-01' and date '2026-12-31' or ot.employee_id<>ws.employee_id)
  ) then raise exception 'Reset diblokir: jadwal Warehouse memiliki referensi lembur di luar periode target.'; end if;

  if exists(
    select 1 from public.overtime_records ot
    join public.attendance_raw_logs r
      on r.id=ot.source_fingerprint_in_log_id or r.id=ot.source_fingerprint_out_log_id
    join public.employees e on e.npk=r.npk
    join public.departments d on d.id=e.department_id
    where upper(trim(d.name))='WAREHOUSE'
      and (r.scan_at at time zone 'Asia/Jakarta')::date between date '2026-11-01' and date '2026-12-31'
      and (ot.work_date not between date '2026-11-01' and date '2026-12-31' or ot.employee_id<>e.id)
  ) then raise exception 'Reset diblokir: raw fingerprint Warehouse menjadi sumber lembur di luar scope.'; end if;

  if exists(
    select 1 from public.work_schedules target_ws
    join public.employees te on te.id=target_ws.employee_id
    join public.departments td on td.id=te.department_id
    where upper(trim(td.name))='WAREHOUSE'
      and target_ws.work_date between date '2026-11-01' and date '2026-12-31'
      and target_ws.batch_id is not null
      and exists(select 1 from public.work_schedules other_ws
        where other_ws.batch_id=target_ws.batch_id
          and (other_ws.work_date not between date '2026-11-01' and date '2026-12-31'
            or not exists(select 1 from public.employees oe join public.departments od on od.id=oe.department_id
              where oe.id=other_ws.employee_id and upper(trim(od.name))='WAREHOUSE')))
  ) then raise exception 'Reset diblokir: terdapat batch jadwal campuran/shared. Audit dan pisahkan batch terlebih dahulu.'; end if;

  -- Any payroll snapshot for a Warehouse employee in an intersecting 29-28
  -- period is a dependency, even when DRAFT/CALCULATED. Never invalidate it.
  -- Payment evidence is also treated as immutable regardless of workflow status.
  if exists(
    select 1 from public.payroll_details pd
    join public.employees e on e.id=pd.employee_id
    join public.departments d on d.id=e.department_id
    join public.payroll_runs pr on pr.id=pd.payroll_run_id
    join public.payroll_periods pp on pp.id=pr.payroll_period_id
    where upper(trim(d.name))='WAREHOUSE'
      and pp.start_date<=date '2026-12-31' and pp.end_date>=date '2026-11-01'
      and (pr.status<>'REJECTED' or pp.status in('APPROVED','PAID','CLOSED')
        or nullif(btrim(pr.payment_reference),'') is not null
        or pr.payment_recorded_at is not null
        or pr.payment_recorded_by is not null)
  ) then
    raise exception 'Reset diblokir: ditemukan payroll snapshot atau bukti pembayaran Warehouse pada periode yang beririsan. Payroll dipertahankan; selesaikan rekonsiliasi melalui mekanisme payroll resmi sebelum reset.';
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

  insert into public.audit_logs(actor_id,action,entity_table,before_data,after_data)
  select v_actor,'RESET_WAREHOUSE_OFF_DAY_REVIEWS','fingerprint_off_day_reviews',
    jsonb_build_object('rows',coalesce(jsonb_agg(to_jsonb(fr)),'[]'::jsonb)),
    jsonb_build_object('deleted',true,'date_from','2026-11-01','date_to','2026-12-31','deleted_at',now())
  from public.fingerprint_off_day_reviews fr
  join public.employees e on e.id=fr.employee_id
  join public.departments d on d.id=e.department_id
  where upper(trim(d.name))='WAREHOUSE'
    and fr.work_date between date '2026-11-01' and date '2026-12-31'
  having count(*)>0;

  delete from public.fingerprint_off_day_reviews fr
  using public.employees e, public.departments d
  where fr.employee_id=e.id and e.department_id=d.id
    and upper(trim(d.name))='WAREHOUSE'
    and fr.work_date between date '2026-11-01' and date '2026-12-31';
  get diagnostics v_off_reviews=row_count;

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

  -- Reset schedules/OFF only for batches wholly contained in Warehouse and
  -- the fixed date range. Mixed/shared batches and legacy rows without a batch
  -- remain untouched and are exposed in the preview.
  -- Migration 081 performs its own dependency checks and records cancellation.
  perform set_config('app.work_schedule_change_reason',
    'Reset operasional Warehouse periode 1 Nov–31 Des 2026; histori disimpan pada audit jadwal.', true);

  for v_batch in
    with target_schedules as (
      select ws.* from public.work_schedules ws
      join public.employees e on e.id=ws.employee_id
      join public.departments d on d.id=e.department_id
      where upper(trim(d.name))='WAREHOUSE'
        and ws.work_date between date '2026-11-01' and date '2026-12-31'
        and ws.batch_id is not null
    ),
    eligible_batches as (
      select ts.batch_id
      from target_schedules ts
      group by ts.batch_id
      having count(*) = (
        select count(*) from public.work_schedules all_ws
        where all_ws.batch_id=ts.batch_id
      )
    )
    select b.* from public.work_schedule_batches b
    join eligible_batches eb on eb.batch_id=b.id
    where b.status<>'CANCELLED'
    order by b.id
  loop
    perform public.cancel_work_schedule_batch(
      v_batch.id,
      'Reset operasional Warehouse periode 1 Nov–31 Des 2026; batch sepenuhnya berada dalam scope.'
    );
    v_batches := v_batches + 1;
  end loop;

  -- Cancelled batch schedule rows can now be removed only after attendance,
  -- overtime and payroll dependencies have been checked. The row-level trigger
  -- from Migration 077/081 writes old values and reason into work_schedule_audit_logs.
  delete from public.work_schedules ws
  using public.employees e, public.departments d
  where ws.employee_id=e.id and e.department_id=d.id
    and upper(trim(d.name))='WAREHOUSE'
    and ws.work_date between date '2026-11-01' and date '2026-12-31'
    and ws.batch_id is not null
    and exists (
      select 1 from public.work_schedule_batches b
      where b.id=ws.batch_id and b.status='CANCELLED'
    )
    and not exists (
      select 1 from public.work_schedules other_ws
      where other_ws.batch_id=ws.batch_id
        and (other_ws.work_date not between date '2026-11-01' and date '2026-12-31'
          or not exists(select 1 from public.employees oe join public.departments od on od.id=oe.department_id
            where oe.id=other_ws.employee_id and upper(trim(od.name))='WAREHOUSE'))
    );
  get diagnostics v_schedules=row_count;

  insert into public.audit_logs(actor_id,action,entity_table,before_data,after_data)
  values(v_actor,'RESET_WAREHOUSE_OPERATIONAL_DATA','warehouse_operational_reset',
    jsonb_build_object('department','WAREHOUSE','date_from','2026-11-01','date_to','2026-12-31'),
    jsonb_build_object('overtime_records',v_overtime,'attendance_records',v_attendance,
      'plant1_absence_decisions',v_decisions,'fingerprint_off_day_reviews',v_off_reviews,'attendance_import_corrections',v_corrections,
      'attendance_raw_logs',v_raw,'work_schedules_deleted',v_schedules,'schedule_batches_cancelled',v_batches,
      'payroll_deleted',false,'completed_at',now()));

  return jsonb_build_object(
    'success',true,'department','WAREHOUSE','date_from','2026-11-01','date_to','2026-12-31',
    'deleted',jsonb_build_object('overtime_records',v_overtime,'attendance_records',v_attendance,
      'plant1_absence_decisions',v_decisions,'fingerprint_off_day_reviews',v_off_reviews,'attendance_import_corrections',v_corrections,
      'attendance_raw_logs',v_raw,'work_schedules',v_schedules,'schedule_batches_cancelled',v_batches),
    'retained',jsonb_build_object('work_schedules',false,'schedule_batch_history',true,'work_schedule_audit_logs',true,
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
DO $$
BEGIN
  IF to_regprocedure('public.reset_department_overtime(text)') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.reset_department_overtime(text) FROM public';
    EXECUTE 'REVOKE ALL ON FUNCTION public.reset_department_overtime(text) FROM authenticated';
  END IF;
END;
$$;
