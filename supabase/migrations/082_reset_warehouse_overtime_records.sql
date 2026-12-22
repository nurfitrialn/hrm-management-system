-- Reset all overtime records for one department only.
-- Status PAID in this module is an application workflow marker, not proof of payroll transfer.
-- Keep employee master, schedules, attendance, fingerprint raw logs, payroll and other departments intact.
create or replace function public.reset_department_overtime(p_department_name text)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_role text;
  v_deleted bigint := 0;
begin
  select role into v_role
    from public.user_profiles
   where id = auth.uid() and is_active = true;

  if v_role is distinct from 'SUPER_ADMIN' then
    raise exception 'Akses ditolak. Reset lembur departemen hanya dapat dilakukan SUPER_ADMIN.';
  end if;

  if upper(trim(coalesce(p_department_name,''))) <> 'WAREHOUSE' then
    raise exception 'Reset ini hanya diizinkan untuk departemen WAREHOUSE.';
  end if;

  delete from public.overtime_records o
   using public.employees e
   join public.departments d on d.id = e.department_id
   where o.employee_id = e.id
     and upper(trim(d.name)) = 'WAREHOUSE';

  get diagnostics v_deleted = row_count;

  insert into public.audit_logs(actor_id, action, entity_table, before_data, after_data)
  values (
    auth.uid(),
    'RESET_DEPARTMENT_OVERTIME',
    'overtime_records',
    jsonb_build_object('department', 'WAREHOUSE', 'deleted_count', v_deleted),
    jsonb_build_object('completed_at', now(), 'scope', 'all statuses')
  );

  return jsonb_build_object(
    'success', true,
    'department', 'WAREHOUSE',
    'deleted_count', v_deleted,
    'message', 'Seluruh catatan lembur Warehouse berhasil direset.'
  );
end;
$$;

revoke all on function public.reset_department_overtime(text) from public;
grant execute on function public.reset_department_overtime(text) to authenticated;
