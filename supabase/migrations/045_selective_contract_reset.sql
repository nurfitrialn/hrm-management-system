-- Dedicated migration for optional reset of employee contracts and private documents.
-- Replaces the selective reset functions with versions that recognize p_scope.contracts.
-- Add a dedicated selective reset scope for employee contract records and documents.
-- Contract deletion does not delete employees, attendance, payroll, or other HR data.

create or replace function public.preview_hrm_reset(p_scope jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, storage
as $$
declare
  v_role text;
  v_counts jsonb := '{}'::jsonb;
  v_total bigint := 0;
begin
  select role into v_role
    from public.user_profiles
   where id = auth.uid() and is_active = true;
  if v_role is distinct from 'SUPER_ADMIN' then
    raise exception 'Akses ditolak. Hanya SUPER_ADMIN aktif.';
  end if;

  if coalesce((p_scope->>'employees')::boolean,false) then
    select count(*) into v_total from public.employees;
    v_counts := v_counts || jsonb_build_object('employees',v_total);
  end if;
  if coalesce((p_scope->>'attendance')::boolean,false) then
    select count(*) into v_total from public.attendance_records;
    v_counts := v_counts || jsonb_build_object('attendance_records',v_total);
    select count(*) into v_total from public.work_schedules;
    v_counts := v_counts || jsonb_build_object('work_schedules',v_total);
    select count(*) into v_total from public.attendance_import_corrections;
    v_counts := v_counts || jsonb_build_object('attendance_import_corrections',v_total);
    select count(*) into v_total from public.attendance_raw_logs;
    v_counts := v_counts || jsonb_build_object('attendance_raw_logs',v_total);
    select count(*) into v_total from public.attendance_imports;
    v_counts := v_counts || jsonb_build_object('attendance_imports',v_total);
  end if;
  if coalesce((p_scope->>'leave')::boolean,false) then
    select count(*) into v_total from public.leave_requests;
    v_counts := v_counts || jsonb_build_object('leave_requests',v_total);
    select count(*) into v_total from public.leave_balances;
    v_counts := v_counts || jsonb_build_object('leave_balances',v_total);
  end if;
  if coalesce((p_scope->>'overtime')::boolean,false) then
    select count(*) into v_total from public.overtime_records;
    v_counts := v_counts || jsonb_build_object('overtime_records',v_total);
  end if;
  if coalesce((p_scope->>'payroll')::boolean,false) then
    select count(*) into v_total from public.payroll_runs where status not in ('APPROVED','PAID','CLOSED');
    v_counts := v_counts || jsonb_build_object('payroll_runs_draft',v_total);
    select count(*) into v_total from public.payroll_periods where status not in ('APPROVED','PAID','CLOSED');
    v_counts := v_counts || jsonb_build_object('payroll_periods_draft',v_total);
    select count(*) into v_total from public.payroll_details;
    v_counts := v_counts || jsonb_build_object('payroll_details',v_total);
    select count(*) into v_total from public.payroll_line_items;
    v_counts := v_counts || jsonb_build_object('payroll_line_items',v_total);
    select count(*) into v_total from public.payslips;
    v_counts := v_counts || jsonb_build_object('payslips',v_total);
  end if;
  if coalesce((p_scope->>'compensation')::boolean,false) then
    select count(*) into v_total from public.employee_compensation;
    v_counts := v_counts || jsonb_build_object('employee_compensation',v_total);
    select count(*) into v_total from public.employee_salary_components;
    v_counts := v_counts || jsonb_build_object('employee_salary_components',v_total);
  end if;
  if coalesce((p_scope->>'fingerprint')::boolean,false) then
    select count(*) into v_total from public.fingerprint_employee_mappings;
    v_counts := v_counts || jsonb_build_object('fingerprint_employee_mappings',v_total);
  end if;
  if coalesce((p_scope->>'contracts')::boolean,false) then
    select count(*) into v_total from public.employee_contracts;
    v_counts := v_counts || jsonb_build_object('employee_contracts',v_total);
    select count(*) into v_total from storage.objects
     where bucket_id = 'employee-contracts';
    v_counts := v_counts || jsonb_build_object('contract_documents',v_total);
  end if;

  return jsonb_build_object('scope',p_scope,'record_counts',v_counts,
    'warning','Preview only. Tidak ada data yang diubah.');
end;
$$;

create or replace function public.reset_hrm_test_data(p_confirmation text, p_scope jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, storage
as $$
declare
  v_role text;
  v_counts jsonb := '{}'::jsonb;
  v_total bigint;
begin
  select role into v_role from public.user_profiles
   where id = auth.uid() and is_active = true;
  if v_role is distinct from 'SUPER_ADMIN' then
    raise exception 'Akses ditolak. Reset hanya dapat dilakukan SUPER_ADMIN.';
  end if;
  if p_confirmation is distinct from 'RESET DATA PERCOBAAN PT APP' then
    raise exception 'Frasa konfirmasi tidak sesuai.';
  end if;
  if p_scope is null or not (
    coalesce((p_scope->>'employees')::boolean,false) or
    coalesce((p_scope->>'attendance')::boolean,false) or
    coalesce((p_scope->>'leave')::boolean,false) or
    coalesce((p_scope->>'overtime')::boolean,false) or
    coalesce((p_scope->>'payroll')::boolean,false) or
    coalesce((p_scope->>'compensation')::boolean,false) or
    coalesce((p_scope->>'fingerprint')::boolean,false) or
    coalesce((p_scope->>'contracts')::boolean,false)
  ) then raise exception 'Pilih minimal satu kelompok data.'; end if;

  if coalesce((p_scope->>'employees')::boolean,false)
     and exists(select 1 from public.user_profiles where employee_id is not null) then
    raise exception 'Reset karyawan dibatalkan: masih ada profil login yang terhubung ke karyawan.';
  end if;

  if coalesce((p_scope->>'payroll')::boolean,false) and (
    exists(select 1 from public.payroll_runs where status in ('APPROVED','PAID','CLOSED')) or
    exists(select 1 from public.payroll_periods where status in ('APPROVED','PAID','CLOSED'))
  ) then raise exception 'Reset payroll dibatalkan: terdapat payroll APPROVED/PAID/CLOSED.'; end if;

  -- Delete contract documents from the private bucket and clear their storage references.
  if coalesce((p_scope->>'contracts')::boolean,false) then
    delete from storage.objects where bucket_id = 'employee-contracts';
    get diagnostics v_total = row_count;
    v_counts := v_counts || jsonb_build_object('contract_documents',v_total);
    delete from public.employee_contracts;
    get diagnostics v_total = row_count;
    v_counts := v_counts || jsonb_build_object('employee_contracts',v_total);
  end if;

  if coalesce((p_scope->>'payroll')::boolean,false) then
    delete from public.payslips;
    get diagnostics v_total = row_count; v_counts := v_counts || jsonb_build_object('payslips',v_total);
    delete from public.payroll_line_items;
    get diagnostics v_total = row_count; v_counts := v_counts || jsonb_build_object('payroll_line_items',v_total);
    delete from public.payroll_details;
    get diagnostics v_total = row_count; v_counts := v_counts || jsonb_build_object('payroll_details',v_total);
    delete from public.payroll_runs where status not in ('APPROVED','PAID','CLOSED');
    get diagnostics v_total = row_count; v_counts := v_counts || jsonb_build_object('payroll_runs',v_total);
    delete from public.payroll_periods where status not in ('APPROVED','PAID','CLOSED');
    get diagnostics v_total = row_count; v_counts := v_counts || jsonb_build_object('payroll_periods',v_total);
  end if;
  if coalesce((p_scope->>'leave')::boolean,false) then
    delete from public.leave_requests;
    get diagnostics v_total = row_count; v_counts := v_counts || jsonb_build_object('leave_requests',v_total);
    delete from public.leave_balances;
    get diagnostics v_total = row_count; v_counts := v_counts || jsonb_build_object('leave_balances',v_total);
  end if;
  if coalesce((p_scope->>'overtime')::boolean,false) then
    delete from public.overtime_records;
    get diagnostics v_total = row_count; v_counts := v_counts || jsonb_build_object('overtime_records',v_total);
  end if;
  if coalesce((p_scope->>'attendance')::boolean,false) then
    delete from public.attendance_records;
    get diagnostics v_total = row_count; v_counts := v_counts || jsonb_build_object('attendance_records',v_total);
    delete from public.work_schedules;
    get diagnostics v_total = row_count; v_counts := v_counts || jsonb_build_object('work_schedules',v_total);
    delete from public.attendance_import_corrections;
    get diagnostics v_total = row_count; v_counts := v_counts || jsonb_build_object('attendance_import_corrections',v_total);
    delete from public.attendance_raw_logs;
    get diagnostics v_total = row_count; v_counts := v_counts || jsonb_build_object('attendance_raw_logs',v_total);
    delete from public.attendance_imports;
    get diagnostics v_total = row_count; v_counts := v_counts || jsonb_build_object('attendance_imports',v_total);
  end if;
  if coalesce((p_scope->>'fingerprint')::boolean,false) then
    delete from public.fingerprint_employee_mappings;
    get diagnostics v_total = row_count; v_counts := v_counts || jsonb_build_object('fingerprint_employee_mappings',v_total);
  end if;
  if coalesce((p_scope->>'compensation')::boolean,false) then
    delete from public.employee_salary_components;
    get diagnostics v_total = row_count; v_counts := v_counts || jsonb_build_object('employee_salary_components',v_total);
    delete from public.employee_compensation;
    get diagnostics v_total = row_count; v_counts := v_counts || jsonb_build_object('employee_compensation',v_total);
  end if;
  if coalesce((p_scope->>'employees')::boolean,false) then
    if exists(select 1 from public.attendance_records) or exists(select 1 from public.leave_requests)
      or exists(select 1 from public.overtime_records) or exists(select 1 from public.work_schedules)
      or exists(select 1 from public.fingerprint_employee_mappings)
      or exists(select 1 from public.employee_compensation)
      or exists(select 1 from public.employee_salary_components)
      or exists(select 1 from public.payroll_details)
      or exists(select 1 from public.leave_balances)
      or exists(select 1 from public.employee_contracts) then
      raise exception 'Reset karyawan dibatalkan: masih ada transaksi atau riwayat kontrak yang mereferensikan karyawan.';
    end if;
    delete from public.employees;
    get diagnostics v_total = row_count; v_counts := v_counts || jsonb_build_object('employees',v_total);
  end if;

  insert into public.audit_logs(actor_id,action,entity_table,before_data,after_data)
  values(auth.uid(),'RESET_SELECTED_OPERATIONAL_DATA','hrm_selected_scope',v_counts,
    jsonb_build_object('completed_at',now(),'scope',p_scope));
  return jsonb_build_object('success',true,'message','Reset kelompok data terpilih berhasil.',
    'scope',p_scope,'deleted_counts',v_counts);
end;
$$;

revoke all on function public.preview_hrm_reset(jsonb) from public;
revoke all on function public.reset_hrm_test_data(text,jsonb) from public;
grant execute on function public.preview_hrm_reset(jsonb) to authenticated;
grant execute on function public.reset_hrm_test_data(text,jsonb) to authenticated;
