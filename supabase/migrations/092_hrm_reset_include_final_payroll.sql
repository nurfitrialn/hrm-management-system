-- HRM full reset v2: explicitly includes finalized payroll/payment evidence.
-- Additive migration; does not rewrite migration 091 and performs no reset at install time.
-- Only the guarded SUPER_ADMIN RPC can enable the transaction-local reset bypass.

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
begin
  select role into v_role
    from public.user_profiles
   where id=auth.uid() and is_active=true;
  if v_role is distinct from 'SUPER_ADMIN' then
    raise exception 'Hanya SUPER_ADMIN aktif yang dapat melihat preview reset.';
  end if;

  select jsonb_agg(jsonb_build_object('table_name',table_name,'rows',row_count,'action','DELETE')
                   order by table_name),
         coalesce(sum(row_count),0)
    into v_tables,v_total
  from (
    select 'work_schedules'::text table_name,count(*)::bigint row_count from public.work_schedules
    union all select 'work_schedule_batches',count(*) from public.work_schedule_batches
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
    'work_rule_settings',(select count(*) from public.work_rule_settings),
    'work_schedule_audit_logs',(select count(*) from public.work_schedule_audit_logs),
    'cancelled_schedule_cleanup_audit',(select count(*) from public.cancelled_schedule_cleanup_audit),
    'audit_logs',(select count(*) from public.audit_logs),
    'payroll_calculation_policy_versions',(select count(*) from public.payroll_calculation_policy_versions),
    'payroll_policy_effective_date_corrections',(select count(*) from public.payroll_policy_effective_date_corrections)
  ) into v_preserved;

  return jsonb_build_object(
    'success',true,
    'read_only',true,
    'delete_inventory',coalesce(v_tables,'[]'::jsonb),
    'delete_total',coalesce(v_total,0),
    'preserve_inventory',v_preserved,
    'blockers','[]'::jsonb,
    'can_execute',true,
    'notes',jsonb_build_array(
      'Preview ini hanya membaca jumlah data dan tidak mengubah data.',
      'Payroll DRAFT, CALCULATED, REVIEWED, APPROVED, PAID, CLOSED, REJECTED, adjustment, slip gaji, rincian, approval dan bukti pembayaran termasuk target penghapusan.',
      'Data karyawan, kontrak kerja, dokumen kontrak, akun, konfigurasi, master organisasi dan kebijakan sistem dipertahankan.',
      'Reset hanya menghapus tabel dalam allowlist eksplisit; tabel di luar daftar tidak disentuh.',
      'Warehouse adalah aplikasi terpisah dan tidak termasuk reset HRM ini.'
    )
  );
end;
$$;

-- Permit protected payroll snapshot/log deletion only inside the explicit reset RPC.
-- Normal application mutations remain protected by the original guards.
create or replace function public.guard_payroll_snapshot_mutation()
returns trigger
language plpgsql
as $$
declare
  v_run_id uuid;
  v_status text;
begin
  if current_setting('app.hrm_full_transaction_reset',true)='on' then
    return case when tg_op='DELETE' then old else new end;
  end if;

  if tg_table_name='payroll_details' then
    v_run_id:=case when tg_op='DELETE' then old.payroll_run_id else new.payroll_run_id end;
  else
    select payroll_run_id into v_run_id
    from public.payroll_details
    where id=case when tg_op='DELETE' then old.payroll_detail_id else new.payroll_detail_id end;
  end if;
  select status into v_status from public.payroll_runs where id=v_run_id for update;
  if v_status is null or v_status not in ('DRAFT','CALCULATED') then
    raise exception 'Snapshot payroll hanya boleh diubah sebelum pemeriksaan HRD. Gunakan adjustment setelah payroll final.';
  end if;
  return case when tg_op='DELETE' then old else new end;
end;
$$;

create or replace function public.prevent_payroll_approval_log_mutation()
returns trigger
language plpgsql
as $$
begin
  if tg_op='DELETE' and current_setting('app.hrm_full_transaction_reset',true)='on' then
    return old;
  end if;
  raise exception 'Riwayat persetujuan payroll bersifat permanen dan tidak dapat diubah/dihapus di luar reset resmi.';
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
  v_payroll_runs_deleted bigint := 0;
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

  perform pg_advisory_xact_lock(hashtext('hrm-full-transaction-reset-v2'));

  v_preview := public.preview_hrm_full_transaction_reset();
  if coalesce((v_preview->>'can_execute')::boolean,false) is not true
     or coalesce((v_preview->>'success')::boolean,false) is not true then
    raise exception 'Reset dibatalkan: preview tidak valid.';
  end if;

  -- Transaction-local flag: only this security-definer execution bypasses
  -- immutable payroll triggers. It automatically resets at transaction end.
  perform set_config('app.hrm_full_transaction_reset','on',true);

  -- Payroll child records first.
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

  -- payroll_runs has a self-referencing adjustment_of_run_id FK (ON DELETE RESTRICT).
  -- Delete leaf runs first, then their source runs, until the table is empty.
  loop
    delete from public.payroll_runs p
     where not exists (
       select 1 from public.payroll_runs child
        where child.adjustment_of_run_id=p.id
     );
    get diagnostics v_count=row_count;
    exit when v_count=0;
    v_payroll_runs_deleted:=v_payroll_runs_deleted+v_count;
  end loop;
  if exists(select 1 from public.payroll_runs) then
    raise exception 'Reset payroll dibatalkan: ditemukan relasi payroll_runs melingkar/tidak dapat dihapus.';
  end if;
  v_deleted:=v_deleted||jsonb_build_object('payroll_runs',v_payroll_runs_deleted);

  -- Remaining HRM transaction records.
  delete from public.payroll_meal_reimbursements where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('payroll_meal_reimbursements',v_count);
  delete from public.overtime_records where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('overtime_records',v_count);
  delete from public.attendance_late_exemption_audit where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('attendance_late_exemption_audit',v_count);
  delete from public.attendance_late_exemptions where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('attendance_late_exemptions',v_count);

  -- Late-exemption rows may reference payroll_periods; delete them before periods.
  delete from public.payroll_periods where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('payroll_periods',v_count);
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
  delete from public.employee_salary_history where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('employee_salary_history',v_count);
  delete from public.employee_salary_components where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('employee_salary_components',v_count);
  delete from public.employee_compensation where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('employee_compensation',v_count);
  delete from public.work_schedules where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('work_schedules',v_count);
  delete from public.work_schedule_batches where id is not null;
  get diagnostics v_count=row_count; v_deleted:=v_deleted||jsonb_build_object('work_schedule_batches',v_count);

  insert into public.audit_logs(actor_id,action,entity_table,before_data,after_data)
  values(v_actor,'RESET_FULL_HRM_TRANSACTION_DATA','hrm_full_transaction_reset',v_preview,
    jsonb_build_object('completed_at',now(),'deleted_counts',v_deleted,
      'preserved',v_preview->'preserve_inventory'));

  return jsonb_build_object(
    'success',true,
    'message','Reset seluruh transaksi HRM termasuk payroll final dan bukti pembayaran berhasil.',
    'deleted_counts',v_deleted,
    'preserved',v_preview->'preserve_inventory'
  );
end;
$$;

revoke all on function public.preview_hrm_full_transaction_reset() from public;
revoke all on function public.execute_hrm_full_transaction_reset(text) from public;
grant execute on function public.preview_hrm_full_transaction_reset() to authenticated;
grant execute on function public.execute_hrm_full_transaction_reset(text) to authenticated;

comment on function public.preview_hrm_full_transaction_reset() is
'Read-only preview for complete HRM transaction reset including finalized payroll/payment evidence; preserves employee/contract masters and system configuration.';
comment on function public.execute_hrm_full_transaction_reset(text) is
'SUPER_ADMIN-only atomic reset of explicit HRM transaction allowlist including payroll final/payment evidence; preserves employees, contracts and system configuration.';
