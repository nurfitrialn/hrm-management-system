-- Full transactional HRM reset, preserving employee/contract masters and system configuration.
-- Installing this migration only defines guarded preview/execute functions; it performs no reset.
-- Execution is intentionally opt-in and must be preceded by the read-only preview.

create or replace function public.preview_hrm_full_transaction_reset()
returns jsonb
language plpgsql
security definer
set search_path = public, auth, storage
as $$
declare
  v_role text;
  v_tables jsonb := '[]'::jsonb;
  v_total bigint := 0;
  v_preserved jsonb;
  v_blockers jsonb := '[]'::jsonb;
begin
  select role into v_role
    from public.user_profiles
   where id=auth.uid() and is_active=true;
  if v_role is distinct from 'SUPER_ADMIN' then
    raise exception 'Hanya SUPER_ADMIN aktif yang dapat melihat preview reset.';
  end if;

  -- Explicit inventory: no dynamic deletion and no schema/table discovery by guess.
  select jsonb_agg(jsonb_build_object('table_name',table_name,'rows',row_count,'action','DELETE')
                   order by table_name),
         coalesce(sum(row_count),0)
    into v_tables,v_total
  from (
    select 'work_schedules'::text table_name,count(*)::bigint row_count from public.work_schedules
    union all select 'work_schedule_batches',count(*) from public.work_schedule_batches
    union all select 'work_schedule_audit_logs',count(*) from public.work_schedule_audit_logs
    union all select 'attendance_records',count(*) from public.attendance_records
    union all select 'attendance_raw_logs',count(*) from public.attendance_raw_logs
    union all select 'attendance_imports',count(*) from public.attendance_imports
    union all select 'attendance_import_corrections',count(*) from public.attendance_import_corrections
    union all select 'fingerprint_off_day_reviews',count(*) from public.fingerprint_off_day_reviews
    union all select 'plant1_absence_decisions',count(*) from public.plant1_absence_decisions
    union all select 'attendance_late_exemptions',count(*) from public.attendance_late_exemptions
    union all select 'attendance_late_exemption_audit',count(*) from public.attendance_late_exemption_audit
    union all select 'leave_requests',count(*) from public.leave_requests
    union all select 'leave_balances',count(*) from public.leave_balances
    union all select 'sickness_records',count(*) from public.sickness_records
    union all select 'overtime_records',count(*) from public.overtime_records
    union all select 'payroll_meal_reimbursements',count(*) from public.payroll_meal_reimbursements
    union all select 'employee_compensation',count(*) from public.employee_compensation
    union all select 'employee_salary_components',count(*) from public.employee_salary_components
    union all select 'employee_salary_history',count(*) from public.employee_salary_history
    union all select 'payroll_run_approvals',count(*) from public.payroll_run_approvals
    union all select 'payroll_adjustments',count(*) from public.payroll_adjustments
    union all select 'payroll_runs',count(*) from public.payroll_runs
    union all select 'payroll_periods',count(*) from public.payroll_periods
    union all select 'payroll_details',count(*) from public.payroll_details
    union all select 'payroll_line_items',count(*) from public.payroll_line_items
    union all select 'payslips',count(*) from public.payslips
    union all select 'payroll_other_deductions',count(*) from public.payroll_other_deductions
    union all select 'fingerprint_employee_mappings',count(*) from public.fingerprint_employee_mappings
  ) inventory;

  select jsonb_build_object(
    'employees',(select count(*) from public.employees),
    'employee_contracts',(select count(*) from public.employee_contracts),
    'contract_documents',(select count(*) from storage.objects where bucket_id='employee-contracts'),
    'user_profiles',(select count(*) from public.user_profiles),
    'departments',(select count(*) from public.departments),
    'positions',(select count(*) from public.positions),
    'shifts',(select count(*) from public.shifts),
    'company_settings',(select count(*) from public.company_settings),
    'payroll_policies',(select count(*) from public.company_payroll_policies),
    'salary_component_definitions',(select count(*) from public.salary_components),
    'fingerprint_employee_mappings',(select count(*) from public.fingerprint_employee_mappings),
    'work_rule_settings',(select count(*) from public.work_rule_settings)
  ) into v_preserved;

  if exists(select 1 from public.payroll_adjustments) then
    v_blockers := v_blockers || jsonb_build_array('Payroll adjustments masih memiliki relasi antar-run; lakukan rekonsiliasi khusus sebelum reset.');
  end if;
  if exists(select 1 from public.payroll_policy_effective_date_corrections) then
    v_blockers := v_blockers || jsonb_build_array('Riwayat koreksi tanggal efektif kebijakan payroll dipertahankan; periksa referensinya sebelum reset.');
  end if;
  -- Never destroy immutable payroll/payment evidence or finalized runs.
  if exists(select 1 from public.payroll_runs where status in ('APPROVED','PAID','CLOSED')
            or nullif(btrim(payment_reference),'') is not null
            or payment_recorded_at is not null or payment_recorded_by is not null) then
    v_blockers := v_blockers || jsonb_build_array('Terdapat payroll final atau bukti pembayaran; reset menyeluruh diblokir untuk melindungi histori payroll.');
  end if;
  if exists(select 1 from public.payroll_periods where status in ('APPROVED','PAID','CLOSED')) then
    v_blockers := v_blockers || jsonb_build_array('Terdapat periode payroll APPROVED/PAID/CLOSED yang harus dipertahankan.');
  end if;
  if exists(select 1 from public.attendance_late_exemptions where payroll_resolution_status in ('PAYROLL_REVIEW_REQUIRED')) then
    v_blockers := v_blockers || jsonb_build_array('Terdapat dispensasi keterlambatan yang memerlukan review payroll.');
  end if;

  return jsonb_build_object(
    'success',true,
    'read_only',true,
    'delete_inventory',coalesce(v_tables,'[]'::jsonb),
    'delete_total',coalesce(v_total,0),
    'preserve_inventory',v_preserved,
    'blockers',v_blockers,
    'can_execute',jsonb_array_length(v_blockers)=0,
    'notes',jsonb_build_array(
      'Preview ini tidak mengubah data.',
      'Daftar transaksi adalah allowlist eksplisit; tabel yang tidak tercantum tidak akan disentuh.',
      'Migration, schema, function, trigger, RLS, storage bucket, konfigurasi dan master data dipertahankan.',
      'Data payroll final atau bukti pembayaran memblokir reset; tidak ada pemaksaan penghapusan.'
    )
  );
end;
$$;

create or replace function public.execute_hrm_full_transaction_reset(p_confirmation text)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, storage
as $$
declare
  v_role text;
  v_actor uuid := auth.uid();
  v_preview jsonb;
  v_deleted jsonb := '{}'::jsonb;
  v_count bigint := 0;
begin
  select role into v_role
    from public.user_profiles
   where id=v_actor and is_active=true;
  if v_role is distinct from 'SUPER_ADMIN' then
    raise exception 'Reset hanya dapat dilakukan SUPER_ADMIN aktif.';
  end if;
  if p_confirmation is distinct from 'RESET SELURUH TRANSAKSI HRM PT APP' then
    raise exception 'Frasa konfirmasi reset tidak sesuai.';
  end if;

  perform pg_advisory_xact_lock(hashtext('hrm-full-transaction-reset-v1'));

  v_preview := public.preview_hrm_full_transaction_reset();
  if coalesce((v_preview->>'can_execute')::boolean,false) is not true then
    raise exception 'Reset diblokir oleh pemeriksaan keselamatan: %',v_preview->'blockers';
  end if;

  -- Ensure no new finalized payroll/payment evidence appeared after preview.
  if exists(select 1 from public.payroll_runs where status in ('APPROVED','PAID','CLOSED')
            or nullif(btrim(payment_reference),'') is not null
            or payment_recorded_at is not null or payment_recorded_by is not null)
     or exists(select 1 from public.payroll_periods where status in ('APPROVED','PAID','CLOSED')) then
    raise exception 'Reset dibatalkan: payroll final atau bukti pembayaran terdeteksi.';
  end if;

  -- Transactional all-or-nothing execution. Each DELETE is explicit and scoped.
  delete from public.payslips where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('payslips',v_count);
  delete from public.payroll_line_items where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('payroll_line_items',v_count);
  delete from public.payroll_details where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('payroll_details',v_count);
  delete from public.payroll_run_approvals where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('payroll_run_approvals',v_count);
  delete from public.payroll_adjustments where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('payroll_adjustments',v_count);
  delete from public.payroll_other_deductions where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('payroll_other_deductions',v_count);
  delete from public.payroll_runs where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('payroll_runs',v_count);
  delete from public.payroll_periods where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('payroll_periods',v_count);

  delete from public.payroll_meal_reimbursements where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('payroll_meal_reimbursements',v_count);
  delete from public.overtime_records where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('overtime_records',v_count);
  delete from public.attendance_late_exemption_audit where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('attendance_late_exemption_audit',v_count);
  delete from public.attendance_late_exemptions where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('attendance_late_exemptions',v_count);
  delete from public.plant1_absence_decisions where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('plant1_absence_decisions',v_count);
  delete from public.fingerprint_off_day_reviews where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('fingerprint_off_day_reviews',v_count);
  delete from public.sickness_records where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('sickness_records',v_count);
  delete from public.attendance_records where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('attendance_records',v_count);
  delete from public.attendance_import_corrections where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('attendance_import_corrections',v_count);
  delete from public.attendance_raw_logs where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('attendance_raw_logs',v_count);
  delete from public.attendance_imports where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('attendance_imports',v_count);

  delete from public.leave_requests where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('leave_requests',v_count);
  delete from public.leave_balances where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('leave_balances',v_count);
  delete from public.sickness_records where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('sickness_records',v_count);

  delete from public.employee_salary_history where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('employee_salary_history',v_count);
  delete from public.employee_salary_components where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('employee_salary_components',v_count);
  delete from public.employee_compensation where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('employee_compensation',v_count);


  -- Work schedules may be referenced by attendance/overtime; those children are already removed.
  delete from public.work_schedules where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('work_schedules',v_count);
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('work_schedule_audit_logs',v_count);
  delete from public.work_schedule_batches where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('work_schedule_batches',v_count);

  insert into public.audit_logs(actor_id,action,entity_table,before_data,after_data)
  values(v_actor,'RESET_FULL_HRM_TRANSACTION_DATA','hrm_full_transaction_reset',v_preview,
    jsonb_build_object('completed_at',now(),'deleted_counts',v_deleted,
      'preserved',v_preview->'preserve_inventory'));

  return jsonb_build_object('success',true,'message','Reset seluruh transaksi HRM berhasil.',
    'deleted_counts',v_deleted,'preserved',v_preview->'preserve_inventory');
end;
$$;

revoke all on function public.preview_hrm_full_transaction_reset() from public;
revoke all on function public.execute_hrm_full_transaction_reset(text) from public;
grant execute on function public.preview_hrm_full_transaction_reset() to authenticated;
grant execute on function public.execute_hrm_full_transaction_reset(text) to authenticated;

comment on function public.preview_hrm_full_transaction_reset() is
'Read-only inventory preview for full HRM transaction reset; preserves employees, contracts and system/master configuration.';
comment on function public.execute_hrm_full_transaction_reset(text) is
'SUPER_ADMIN-only atomic reset of explicit HRM transaction allowlist; never deletes employees, contracts or system configuration.';
