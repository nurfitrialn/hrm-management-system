-- Diagnose dependencies before deleting employee test rows.
create or replace function public.inspect_employee_reset_dependencies(p_employee_ids uuid[] default null)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_role text;
  v_result jsonb;
begin
  select role into v_role
  from public.user_profiles
  where id = auth.uid() and is_active = true;
  if v_role is distinct from 'SUPER_ADMIN' then
    raise exception 'Akses ditolak. Diagnosis hanya untuk SUPER_ADMIN.';
  end if;

  with target as (
    select e.id, e.npk, e.full_name
    from public.employees e
    where p_employee_ids is null or e.id = any(p_employee_ids)
  ),
  dependencies as (
    select 'user_profiles'::text as source_table, up.employee_id, count(*)::bigint as row_count
    from public.user_profiles up join target t on t.id = up.employee_id
    group by up.employee_id
    union all
    select 'attendance_records', ar.employee_id, count(*)::bigint
    from public.attendance_records ar join target t on t.id = ar.employee_id group by ar.employee_id
    union all
    select 'employee_compensation', ec.employee_id, count(*)::bigint
    from public.employee_compensation ec join target t on t.id = ec.employee_id group by ec.employee_id
    union all
    select 'employee_salary_components', esc.employee_id, count(*)::bigint
    from public.employee_salary_components esc join target t on t.id = esc.employee_id group by esc.employee_id
    union all
    select 'leave_balances', lb.employee_id, count(*)::bigint
    from public.leave_balances lb join target t on t.id = lb.employee_id group by lb.employee_id
    union all
    select 'leave_requests', lr.employee_id, count(*)::bigint
    from public.leave_requests lr join target t on t.id = lr.employee_id group by lr.employee_id
    union all
    select 'overtime_records', ot.employee_id, count(*)::bigint
    from public.overtime_records ot join target t on t.id = ot.employee_id group by ot.employee_id
    union all
    select 'fingerprint_employee_mappings', fm.employee_id, count(*)::bigint
    from public.fingerprint_employee_mappings fm join target t on t.id = fm.employee_id group by fm.employee_id
    union all
    select 'payroll_details', pd.employee_id, count(*)::bigint
    from public.payroll_details pd join target t on t.id = pd.employee_id group by pd.employee_id
    union all
    select 'work_schedules', ws.employee_id, count(*)::bigint
    from public.work_schedules ws join target t on t.id = ws.employee_id group by ws.employee_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'employee_id',t.id,'npk',t.npk,'name',t.full_name,
    'dependencies',coalesce((
      select jsonb_agg(jsonb_build_object('table',d.source_table,'rows',d.row_count))
      from dependencies d where d.employee_id=t.id
    ),'[]'::jsonb)
  ) order by t.npk),'[]'::jsonb)
  into v_result
  from target t;

  return jsonb_build_object('success',true,'employees',v_result);
end;
$$;

revoke all on function public.inspect_employee_reset_dependencies(uuid[]) from public;
grant execute on function public.inspect_employee_reset_dependencies(uuid[]) to authenticated;
comment on function public.inspect_employee_reset_dependencies(uuid[]) is
'Read-only dependency diagnostic for employee reset. SUPER_ADMIN only.';
