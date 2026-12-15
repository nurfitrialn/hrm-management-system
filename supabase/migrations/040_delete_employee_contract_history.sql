-- Safe deletion of an employee contract history record and its linked document.
-- Only active Super Admin and HRD may invoke this function.
-- If the deleted row is ACTIVE, restore the next latest valid history row as ACTIVE
-- and synchronize employees.end_date with the restored current contract.
create or replace function public.delete_employee_contract_history(p_contract_id uuid)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_role text;
  v_contract public.employee_contracts%rowtype;
  v_previous public.employee_contracts%rowtype;
  v_has_previous boolean := false;
begin
  select role into v_role
  from public.user_profiles
  where id = auth.uid() and is_active = true;

  if v_role is distinct from 'SUPER_ADMIN'
    and v_role is distinct from 'HRD' then
    raise exception 'Akses ditolak. Penghapusan riwayat kontrak hanya untuk Super Admin atau HRD.';
  end if;

  if p_contract_id is null then
    raise exception 'ID riwayat kontrak wajib diisi.';
  end if;

  select * into v_contract
  from public.employee_contracts
  where id = p_contract_id
  for update;

  if not found then
    raise exception 'Riwayat kontrak tidak ditemukan.';
  end if;

  perform 1 from public.employees where id = v_contract.employee_id for update;

  delete from public.employee_contracts where id = v_contract.id;

  if v_contract.status = 'ACTIVE' then
    select * into v_previous
    from public.employee_contracts
    where employee_id = v_contract.employee_id
      and status in ('SUPERSEDED','ENDED')
    order by start_date desc, created_at desc
    limit 1
    for update;

    v_has_previous := found;

    if v_has_previous then
      update public.employee_contracts
      set status = case
        when end_date is not null and end_date < current_date then 'ENDED'
        else 'ACTIVE'
      end,
      updated_at = now()
      where id = v_previous.id;

      update public.employees
      set end_date = v_previous.end_date,
          employment_status = case
            when v_previous.end_date is not null and v_previous.end_date < current_date then 'INACTIVE'
            else 'ACTIVE'
          end,
          updated_at = now()
      where id = v_contract.employee_id;
    else
      update public.employees
      set end_date = null,
          updated_at = now()
      where id = v_contract.employee_id;
    end if;
  end if;
end;
$$;

revoke all on function public.delete_employee_contract_history(uuid) from public;
grant execute on function public.delete_employee_contract_history(uuid) to authenticated;

comment on function public.delete_employee_contract_history(uuid) is
'Deletes one contract history row for active Super Admin or HRD. If the active row is removed, restores the most recent prior contract when available and synchronizes employee status/end date.';
