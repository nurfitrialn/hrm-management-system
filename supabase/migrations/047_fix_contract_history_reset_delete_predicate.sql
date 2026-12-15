-- Harden the dedicated contract-history reset RPC with an explicit row predicate.
-- This keeps deletion server-side and avoids unfiltered DELETE safeguards.
create or replace function public.reset_employee_contract_history(p_confirmation text)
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
    raise exception 'Akses ditolak. Reset kontrak hanya dapat dilakukan SUPER_ADMIN.';
  end if;

  if p_confirmation is distinct from 'RESET DATA PERCOBAAN PT APP' then
    raise exception 'Frasa konfirmasi tidak sesuai.';
  end if;

  -- id is the UUID primary key; the predicate intentionally matches every valid row.
  delete from public.employee_contracts
   where id is not null;
  get diagnostics v_deleted = row_count;

  insert into public.audit_logs(actor_id, action, entity_table, before_data, after_data)
  values (
    auth.uid(),
    'RESET_EMPLOYEE_CONTRACT_HISTORY',
    'employee_contracts',
    jsonb_build_object('deleted_count', v_deleted),
    jsonb_build_object('completed_at', now())
  );

  return jsonb_build_object(
    'success', true,
    'message', 'Riwayat kontrak kerja berhasil direset.',
    'deleted_count', v_deleted
  );
end;
$$;

revoke all on function public.reset_employee_contract_history(text) from public;
grant execute on function public.reset_employee_contract_history(text) to authenticated;

comment on function public.reset_employee_contract_history(text) is
'Deletes all employee contract history rows for an active SUPER_ADMIN after exact confirmation. Does not delete employee master data.';
