-- Granular, SUPER_ADMIN-only reset controls.
-- Categories are independent; FK constraints remain the final safety barrier.
drop function if exists public.reset_hrm_test_data(text);

create or replace function public.reset_hrm_test_data(
  p_confirmation text,
  p_scope jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_role text;
  v_counts jsonb := '{}'::jsonb;
  v_employees boolean := coalesce((p_scope->>'employees')::boolean, false);
  v_attendance boolean := coalesce((p_scope->>'attendance')::boolean, false);
  v_leave boolean := coalesce((p_scope->>'leave')::boolean, false);
  v_overtime boolean := coalesce((p_scope->>'overtime')::boolean, false);
  v_payroll boolean := coalesce((p_scope->>'payroll')::boolean, false);
  v_compensation boolean := coalesce((p_scope->>'compensation')::boolean, false);
  v_fingerprint boolean := coalesce((p_scope->>'fingerprint')::boolean, false);
  v_n integer;
begin
  select role into v_role from public.user_profiles
  where id = auth.uid() and is_active = true;
  if v_role is distinct from 'SUPER_ADMIN' then
    raise exception 'Akses ditolak. Reset hanya dapat dilakukan oleh SUPER_ADMIN aktif.';
  end if;
  if p_confirmation is distinct from 'RESET DATA PERCOBAAN PT APP' then
    raise exception 'Frasa konfirmasi tidak sesuai.';
  end if;
  if not (v_employees or v_attendance or v_leave or v_overtime or v_payroll or v_compensation or v_fingerprint) then
    raise exception 'Pilih minimal satu kelompok data yang akan direset.';
  end if;

  if v_payroll and (
    exists(select 1 from public.payroll_runs where status in ('APPROVED','PAID','CLOSED'))
    or exists(select 1 from public.payroll_periods where status in ('APPROVED','PAID','CLOSED'))
  ) then
    raise exception 'Reset payroll dibatalkan: terdapat payroll APPROVED/PAID/CLOSED.';
  end if;

  if v_employees and exists(select 1 from public.user_profiles where employee_id is not null) then
    raise exception 'Reset karyawan dibatalkan: masih ada akun pengguna yang terhubung ke karyawan.';
  end if;

  if v_payroll then
    delete from public.payslips; get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('payslips',v_n);
    delete from public.payroll_line_items; get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('payroll_line_items',v_n);
    delete from public.payroll_details; get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('payroll_details',v_n);
    delete from public.payroll_runs; get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('payroll_runs',v_n);
    delete from public.payroll_periods; get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('payroll_periods',v_n);
  end if;

  if v_compensation then
    delete from public.employee_salary_components; get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('employee_salary_components',v_n);
    delete from public.employee_compensation; get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('employee_compensation',v_n);
  end if;

  if v_leave then
    delete from public.leave_balances; get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('leave_balances',v_n);
    delete from public.leave_requests; get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('leave_requests',v_n);
  end if;

  if v_overtime then
    delete from public.overtime_records; get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('overtime_records',v_n);
  end if;

  if v_attendance then
    delete from public.attendance_records; get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('attendance_records',v_n);
    delete from public.work_schedules; get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('work_schedules',v_n);
    delete from public.attendance_import_corrections; get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('attendance_import_corrections',v_n);
    delete from public.attendance_raw_logs; get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('attendance_raw_logs',v_n);
    delete from public.attendance_imports; get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('attendance_imports',v_n);
  end if;

  if v_fingerprint then
    delete from public.fingerprint_employee_mappings; get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('fingerprint_employee_mappings',v_n);
  end if;

  if v_employees then
    delete from public.employees; get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('employees',v_n);
  end if;

  insert into public.audit_logs(actor_id,action,entity_table,before_data,after_data)
  values(auth.uid(),'RESET_TEST_DATA','hrm_selected_data',v_counts,
    jsonb_build_object('completed_at',now(),'scope',p_scope));

  return jsonb_build_object('success',true,'message','Reset data terpilih berhasil.','selected_scope',p_scope,'deleted_counts',v_counts);
end;
$$;

revoke all on function public.reset_hrm_test_data(text,jsonb) from public;
grant execute on function public.reset_hrm_test_data(text,jsonb) to authenticated;
comment on function public.reset_hrm_test_data(text,jsonb) is
'Granular SUPER_ADMIN-only HRM test data reset. Explicit selected scope; preserves auth, user profiles, organization masters, shifts, company settings and payroll policy.';
