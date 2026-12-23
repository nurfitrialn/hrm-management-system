-- Controlled cleanup for schedules attached to CANCELLED batches.
-- Migration adds preview and execute procedures only; cleanup is not run here.
-- Fingerprint raw logs, attendance, overtime and payroll are never deleted.

create table if not exists public.cancelled_schedule_cleanup_audit (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null,
  work_schedule_id uuid not null,
  employee_id uuid not null references public.employees(id) on delete restrict,
  work_date date not null,
  action text not null check (action in ('BATCH_LINK_DETACHED','RETAINED_WITH_DEPENDENCIES')),
  previous_batch_id uuid,
  batch_code_snapshot text,
  attendance_count integer not null default 0,
  overtime_count integer not null default 0,
  payroll_count integer not null default 0,
  actor_id uuid references public.user_profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  details jsonb not null default '{}'::jsonb
);

create index if not exists cancelled_schedule_cleanup_audit_batch_idx
  on public.cancelled_schedule_cleanup_audit(batch_id, created_at desc);
create index if not exists cancelled_schedule_cleanup_audit_schedule_idx
  on public.cancelled_schedule_cleanup_audit(work_schedule_id, created_at desc);

alter table public.cancelled_schedule_cleanup_audit enable row level security;
drop policy if exists cancelled_schedule_cleanup_audit_hr_read on public.cancelled_schedule_cleanup_audit;
create policy cancelled_schedule_cleanup_audit_hr_read
  on public.cancelled_schedule_cleanup_audit
  for select to authenticated using (public.is_hr_admin());
grant select on public.cancelled_schedule_cleanup_audit to authenticated;

create or replace function public.preview_cancelled_schedule_cleanup(p_batch_id uuid default null)
returns jsonb language plpgsql security definer set search_path=public
as $$
declare v_result jsonb;
begin
  if auth.uid() is null or not public.is_hr_admin() then
    raise exception 'Akses hanya untuk HRD atau SUPER_ADMIN.';
  end if;

  with cancelled_schedules as (
    select ws.id,ws.batch_id,ws.employee_id,ws.work_date,b.batch_code
    from public.work_schedules ws
    join public.work_schedule_batches b on b.id=ws.batch_id
    where b.status='CANCELLED'
      and (p_batch_id is null or ws.batch_id=p_batch_id)
  ), dependencies as (
    select cs.*,
      (select count(*)::integer from public.attendance_records ar where ar.work_schedule_id=cs.id) attendance_count,
      (select count(*)::integer from public.overtime_records ot
        where ot.source_work_schedule_id=cs.id
          or (ot.employee_id=cs.employee_id and ot.work_date=cs.work_date)) overtime_count,
      (select count(*)::integer from public.overtime_records ot
        join public.attendance_raw_logs r
          on r.id=ot.source_fingerprint_in_log_id
          or r.id=ot.source_fingerprint_out_log_id
        where ot.employee_id=cs.employee_id and ot.work_date=cs.work_date) fingerprint_overtime_source_count,
      (select count(distinct pd.id)::integer
       from public.payroll_details pd
       join public.payroll_runs pr on pr.id=pd.payroll_run_id
       join public.payroll_periods pp on pp.id=pr.payroll_period_id
       where pr.status<>'REJECTED'
         and pp.start_date<=cs.work_date and pp.end_date>=cs.work_date
         and pd.employee_id=cs.employee_id) payroll_count
    from cancelled_schedules cs
  ), safe_counts as (
    select * from dependencies
    where attendance_count=0 and overtime_count=0 and payroll_count=0 and fingerprint_overtime_source_count=0
  ), retained_counts as (
    select * from dependencies
    where attendance_count>0 or overtime_count>0 or payroll_count>0 or fingerprint_overtime_source_count>0
  )
  select jsonb_build_object(
    'scope_batch_id',p_batch_id,
    'cancelled_batch_count',(select count(distinct batch_id) from dependencies),
    'cancelled_schedule_count',(select count(*) from dependencies),
    'safe_to_detach_count',(select count(*) from safe_counts),
    'retained_with_dependencies_count',(select count(*) from retained_counts),
    'attendance_dependency_count',(select coalesce(sum(attendance_count),0) from dependencies),
    'overtime_dependency_count',(select coalesce(sum(overtime_count),0) from dependencies),
    'payroll_dependency_count',(select coalesce(sum(payroll_count),0) from dependencies),
    'fingerprint_overtime_source_count',(select coalesce(sum(fingerprint_overtime_source_count),0) from dependencies),
    'safe_preview',(select coalesce(jsonb_agg(jsonb_build_object(
      'work_schedule_id',id,'batch_id',batch_id,'batch_code',batch_code,
      'employee_id',employee_id,'work_date',work_date
    ) order by work_date,employee_id),'[]'::jsonb) from safe_counts),
    'retained_preview',(select coalesce(jsonb_agg(jsonb_build_object(
      'work_schedule_id',id,'batch_id',batch_id,'batch_code',batch_code,
      'employee_id',employee_id,'work_date',work_date,
      'attendance_count',attendance_count,'overtime_count',overtime_count,'payroll_count',payroll_count,
      'fingerprint_overtime_source_count',fingerprint_overtime_source_count
    ) order by work_date,employee_id),'[]'::jsonb) from retained_counts)
  ) into v_result;
  return v_result;
end;
$$;

-- Preserve the existing no-argument RPC signature for any current callers.
drop function if exists public.preview_cancelled_schedule_cleanup();
create function public.preview_cancelled_schedule_cleanup()
returns jsonb language sql security definer set search_path=public
as $function$
  select public.preview_cancelled_schedule_cleanup(null::uuid);
$function$;

create or replace function public.execute_cancelled_schedule_cleanup(p_batch_ids uuid[] default null)
returns jsonb language plpgsql security definer set search_path=public
as $$
declare
  v_actor uuid:=auth.uid();
  v_schedule record;
  v_detached integer:=0;
  v_retained integer:=0;
  v_attendance integer;
  v_overtime integer;
  v_fingerprint integer;
  v_payroll integer;
begin
  if v_actor is null or not public.is_hr_admin() then
    raise exception 'Akses hanya untuk HRD atau SUPER_ADMIN.';
  end if;

  perform b.id
  from public.work_schedule_batches b
  where b.status='CANCELLED' and (p_batch_ids is null or b.id=any(p_batch_ids))
  order by b.id
  for update;

  for v_schedule in
    select ws.id,ws.batch_id,ws.employee_id,ws.work_date,b.batch_code
    from public.work_schedules ws
    join public.work_schedule_batches b on b.id=ws.batch_id
    where b.status='CANCELLED'
      and (p_batch_ids is null or ws.batch_id=any(p_batch_ids))
    order by ws.batch_id,ws.work_date,ws.employee_id
    for update of ws
  loop
    select count(*)::integer into v_attendance
    from public.attendance_records ar where ar.work_schedule_id=v_schedule.id;

    select count(*)::integer into v_overtime
    from public.overtime_records ot
    where ot.source_work_schedule_id=v_schedule.id
       or (ot.employee_id=v_schedule.employee_id and ot.work_date=v_schedule.work_date);

    select count(*)::integer into v_fingerprint
    from public.overtime_records ot
    join public.attendance_raw_logs r
      on r.id=ot.source_fingerprint_in_log_id
      or r.id=ot.source_fingerprint_out_log_id
    where ot.employee_id=v_schedule.employee_id
      and ot.work_date=v_schedule.work_date;

    select count(distinct pd.id)::integer into v_payroll
    from public.payroll_details pd
    join public.payroll_runs pr on pr.id=pd.payroll_run_id
    join public.payroll_periods pp on pp.id=pr.payroll_period_id
    where pr.status<>'REJECTED'
      and pp.start_date<=v_schedule.work_date and pp.end_date>=v_schedule.work_date
      and pd.employee_id=v_schedule.employee_id;

    if v_attendance=0 and v_overtime=0 and v_payroll=0 and v_fingerprint=0 then
      insert into public.cancelled_schedule_cleanup_audit(
        batch_id,work_schedule_id,employee_id,work_date,action,
        previous_batch_id,batch_code_snapshot,actor_id,details
      ) values (
        v_schedule.batch_id,v_schedule.id,v_schedule.employee_id,v_schedule.work_date,
        'BATCH_LINK_DETACHED',v_schedule.batch_id,v_schedule.batch_code,v_actor,
        jsonb_build_object('reason','Batch CANCELLED dan jadwal tidak memiliki dependensi absensi/lembur/payroll.')
      );

      update public.work_schedules
      set batch_id=null,
          notes=concat_ws(E'\\n',nullif(notes,''),'Referensi batch CANCELLED dilepas melalui cleanup terkontrol; jadwal dan fingerprint historis dipertahankan.')
      where id=v_schedule.id and batch_id=v_schedule.batch_id;
      v_detached:=v_detached+1;
    else
      insert into public.cancelled_schedule_cleanup_audit(
        batch_id,work_schedule_id,employee_id,work_date,action,
        previous_batch_id,batch_code_snapshot,attendance_count,overtime_count,
        payroll_count,actor_id,details
      ) values (
        v_schedule.batch_id,v_schedule.id,v_schedule.employee_id,v_schedule.work_date,
        'RETAINED_WITH_DEPENDENCIES',v_schedule.batch_id,v_schedule.batch_code,
        v_attendance,v_overtime,v_payroll,v_actor,
        jsonb_build_object('reason','Relasi dipertahankan karena masih terkait transaksi operasional atau fingerprint sumber lembur.','fingerprint_overtime_source_count',v_fingerprint)
      );
      v_retained:=v_retained+1;
    end if;
  end loop;

  insert into public.audit_logs(actor_id,action,entity_table,before_data,after_data)
  values(v_actor,'CANCELLED_SCHEDULE_BATCH_CLEANUP','work_schedules',
    jsonb_build_object('batch_ids',p_batch_ids),
    jsonb_build_object('detached_batch_links',v_detached,'retained_with_dependencies',v_retained,'executed_at',now()));

  return jsonb_build_object('success',true,'detached_batch_links',v_detached,
    'retained_with_dependencies',v_retained,'fingerprint_raw_logs_deleted',0,
    'attendance_records_deleted',0,'overtime_records_deleted',0,'payroll_records_deleted',0);
end;
$$;

revoke all on function public.preview_cancelled_schedule_cleanup() from public;
revoke all on function public.execute_cancelled_schedule_cleanup(uuid[]) from public;
grant execute on function public.preview_cancelled_schedule_cleanup() to authenticated;
grant execute on function public.execute_cancelled_schedule_cleanup(uuid[]) to authenticated;

comment on function public.preview_cancelled_schedule_cleanup() is
  'Read-only preview of schedules linked to CANCELLED batches and their attendance/overtime/payroll dependencies.';
comment on function public.execute_cancelled_schedule_cleanup(uuid[]) is
  'Detaches only dependency-free batch_id references from cancelled schedules. Does not delete schedule, raw fingerprint, attendance, overtime or payroll rows.';
