-- Restore the batch-scoped cleanup preview RPC on databases where migration 089
-- was already applied before its function signature was corrected.
-- This is a forward-only migration: it does not delete or update operational data.

create or replace function public.preview_cancelled_schedule_cleanup(p_batch_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result jsonb;
begin
  if auth.uid() is null or not public.is_hr_admin() then
    raise exception 'Akses hanya untuk HRD atau SUPER_ADMIN.';
  end if;

  with cancelled_schedules as (
    select ws.id, ws.batch_id, ws.employee_id, ws.work_date, b.batch_code
    from public.work_schedules ws
    join public.work_schedule_batches b on b.id = ws.batch_id
    where b.status = 'CANCELLED'
      and (p_batch_id is null or ws.batch_id = p_batch_id)
  ),
  dependencies as (
    select cs.*,
      (select count(*)::integer
       from public.attendance_records ar
       where ar.work_schedule_id = cs.id) as attendance_count,
      (select count(*)::integer
       from public.overtime_records ot
       where ot.source_work_schedule_id = cs.id
          or (ot.employee_id = cs.employee_id and ot.work_date = cs.work_date)) as overtime_count,
      (select count(*)::integer
       from public.overtime_records ot
       join public.attendance_raw_logs r
         on r.id = ot.source_fingerprint_in_log_id
         or r.id = ot.source_fingerprint_out_log_id
       where ot.employee_id = cs.employee_id
         and ot.work_date = cs.work_date) as fingerprint_overtime_source_count,
      (select count(distinct pd.id)::integer
       from public.payroll_details pd
       join public.payroll_runs pr on pr.id = pd.payroll_run_id
       join public.payroll_periods pp on pp.id = pr.payroll_period_id
       where pr.status <> 'REJECTED'
         and pp.start_date <= cs.work_date
         and pp.end_date >= cs.work_date
         and pd.employee_id = cs.employee_id) as payroll_count
    from cancelled_schedules cs
  ),
  safe_counts as (
    select *
    from dependencies
    where attendance_count = 0
      and overtime_count = 0
      and payroll_count = 0
      and fingerprint_overtime_source_count = 0
  ),
  retained_counts as (
    select *
    from dependencies
    where attendance_count > 0
       or overtime_count > 0
       or payroll_count > 0
       or fingerprint_overtime_source_count > 0
  )
  select jsonb_build_object(
    'scope_batch_id', p_batch_id,
    'cancelled_batch_count', (select count(distinct batch_id) from dependencies),
    'cancelled_schedule_count', (select count(*) from dependencies),
    'safe_to_detach_count', (select count(*) from safe_counts),
    'retained_with_dependencies_count', (select count(*) from retained_counts),
    'attendance_dependency_count', (select coalesce(sum(attendance_count), 0) from dependencies),
    'overtime_dependency_count', (select coalesce(sum(overtime_count), 0) from dependencies),
    'payroll_dependency_count', (select coalesce(sum(payroll_count), 0) from dependencies),
    'fingerprint_overtime_source_count', (select coalesce(sum(fingerprint_overtime_source_count), 0) from dependencies),
    'safe_preview', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'work_schedule_id', id,
        'batch_id', batch_id,
        'batch_code', batch_code,
        'employee_id', employee_id,
        'work_date', work_date
      ) order by work_date, employee_id), '[]'::jsonb)
      from safe_counts
    ),
    'retained_preview', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'work_schedule_id', id,
        'batch_id', batch_id,
        'batch_code', batch_code,
        'employee_id', employee_id,
        'work_date', work_date,
        'attendance_count', attendance_count,
        'overtime_count', overtime_count,
        'payroll_count', payroll_count,
        'fingerprint_overtime_source_count', fingerprint_overtime_source_count
      ) order by work_date, employee_id), '[]'::jsonb)
      from retained_counts
    )
  ) into v_result;

  return v_result;
end;
$$;

-- Keep the existing all-batches RPC for callers that refresh the global summary.
create or replace function public.preview_cancelled_schedule_cleanup()
returns jsonb
language sql
security definer
set search_path = public
as $function$
  select public.preview_cancelled_schedule_cleanup(null::uuid);
$function$;

revoke all on function public.preview_cancelled_schedule_cleanup(uuid) from public;
revoke all on function public.preview_cancelled_schedule_cleanup() from public;
grant execute on function public.preview_cancelled_schedule_cleanup(uuid) to authenticated;
grant execute on function public.preview_cancelled_schedule_cleanup() to authenticated;

comment on function public.preview_cancelled_schedule_cleanup(uuid) is
  'Read-only, HR-authorized preview scoped to one CANCELLED schedule batch; NULL previews all batches.';
comment on function public.preview_cancelled_schedule_cleanup() is
  'Read-only, HR-authorized preview across all CANCELLED schedule batches.';

-- Ensure PostgREST sees the restored overload immediately after migration.
notify pgrst, 'reload schema';
