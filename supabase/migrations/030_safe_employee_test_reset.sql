-- Controlled reset of HRM test/operational data.
-- Preserves auth users, user profiles, organization masters, shifts, company settings,
-- salary component definitions and company payroll policy.
-- This function is restricted to SUPER_ADMIN and requires an explicit confirmation phrase.

create or replace function public.reset_hrm_test_data(p_confirmation text)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_role text;
  v_counts jsonb := '{}'::jsonb;
  v_deleted jsonb;
begin
  select role into v_role
  from public.user_profiles
  where id = auth.uid() and is_active = true;

  if v_role is distinct from 'SUPER_ADMIN' then
    raise exception 'Akses ditolak. Reset data percobaan hanya dapat dilakukan oleh SUPER_ADMIN.';
  end if;

  if p_confirmation is distinct from 'RESET DATA PERCOBAAN PT APP' then
    raise exception 'Frasa konfirmasi tidak sesuai.';
  end if;

  -- Refuse to touch payroll history that is approved, paid, or closed,
  -- whether the status is recorded on a run or on its period.
  if exists (
    select 1
    from public.payroll_runs
    where status in ('APPROVED','PAID','CLOSED')
  ) or exists (
    select 1
    from public.payroll_periods
    where status in ('APPROVED','PAID','CLOSED')
  ) then
    raise exception 'Reset dibatalkan: terdapat periode/proses payroll APPROVED/PAID/CLOSED. Riwayat payroll harus dipertahankan.';
  end if;

  -- Keep user_profiles and auth identities intact.
  -- Employee rows referenced by a login profile are preserved; delete only unlinked
  -- employee test rows. This avoids deleting or unlinking real employee accounts.
  -- Any remaining foreign-key dependency from operational records aborts the transaction.
  -- Remove dependent operational records in FK-safe order.
  with d as (
    delete from public.payslips
    returning 1
  )
  select jsonb_set(v_counts, '{payslips}', to_jsonb(count(*)), true)
    into v_counts from d;

  with d as (
    delete from public.payroll_line_items
    returning 1
  )
  select v_counts || jsonb_build_object('payroll_line_items', count(*))
    into v_counts from d;

  with d as (
    delete from public.payroll_details
    returning 1
  )
  select v_counts || jsonb_build_object('payroll_details', count(*))
    into v_counts from d;

  with d as (
    delete from public.payroll_runs
    returning 1
  )
  select v_counts || jsonb_build_object('payroll_runs', count(*))
    into v_counts from d;

  with d as (
    delete from public.payroll_periods
    returning 1
  )
  select v_counts || jsonb_build_object('payroll_periods', count(*))
    into v_counts from d;

  with d as (
    delete from public.employee_salary_components
    returning 1
  )
  select v_counts || jsonb_build_object('employee_salary_components', count(*))
    into v_counts from d;

  with d as (
    delete from public.employee_compensation
    returning 1
  )
  select v_counts || jsonb_build_object('employee_compensation', count(*))
    into v_counts from d;

  with d as (
    delete from public.leave_balances
    returning 1
  )
  select v_counts || jsonb_build_object('leave_balances', count(*))
    into v_counts from d;

  with d as (
    delete from public.leave_requests
    returning 1
  )
  select v_counts || jsonb_build_object('leave_requests', count(*))
    into v_counts from d;

  with d as (
    delete from public.overtime_records
    returning 1
  )
  select v_counts || jsonb_build_object('overtime_records', count(*))
    into v_counts from d;

  with d as (
    delete from public.attendance_records
    returning 1
  )
  select v_counts || jsonb_build_object('attendance_records', count(*))
    into v_counts from d;

  with d as (
    delete from public.work_schedules
    returning 1
  )
  select v_counts || jsonb_build_object('work_schedules', count(*))
    into v_counts from d;

  with d as (
    delete from public.attendance_import_corrections
    returning 1
  )
  select v_counts || jsonb_build_object('attendance_import_corrections', count(*))
    into v_counts from d;

  with d as (
    delete from public.attendance_raw_logs
    returning 1
  )
  select v_counts || jsonb_build_object('attendance_raw_logs', count(*))
    into v_counts from d;

  with d as (
    delete from public.attendance_imports
    returning 1
  )
  select v_counts || jsonb_build_object('attendance_imports', count(*))
    into v_counts from d;

  -- Fingerprint mapping points to employees with ON DELETE RESTRICT.
  with d as (
    delete from public.fingerprint_employee_mappings
    returning 1
  )
  select v_counts || jsonb_build_object('fingerprint_employee_mappings', count(*))
    into v_counts from d;

  with d as (
    delete from public.employees e
    where not exists (
      select 1 from public.user_profiles up where up.employee_id = e.id
    )
    returning 1
  )
  select v_counts || jsonb_build_object('employees', count(*))
    into v_counts from d;

  select v_counts || jsonb_build_object(
    'employees_preserved_linked_to_user_profiles',
    count(*)
  )
  into v_counts
  from public.employees e
  where exists (
    select 1 from public.user_profiles up where up.employee_id = e.id
  );

  -- Record reset in audit trail (preserved).
  insert into public.audit_logs(actor_id, action, entity_table, before_data, after_data)
  values (
    auth.uid(),
    'RESET_TEST_DATA',
    'hrm_operational_data',
    v_counts,
    jsonb_build_object('completed_at', now(), 'scope', 'operational and employee test data')
  );

  return jsonb_build_object(
    'success', true,
    'message', 'Data percobaan dan data operasional terkait berhasil dibersihkan.',
    'deleted_counts', v_counts
  );
end;
$$;

revoke all on function public.reset_hrm_test_data(text) from public;
grant execute on function public.reset_hrm_test_data(text) to authenticated;


-- Note: this migration is re-runnable. It preserves employee rows linked to user profiles.

comment on function public.reset_hrm_test_data(text) is
'Explicit SUPER_ADMIN-only reset for HRM test/operational data. Preserves login identities and company/master configuration.';
