-- Align contract access with the final HRM role policy:
-- only SUPER_ADMIN and HRD may read/manage employee contracts.
-- This migration is intentionally idempotent and safe to apply more than once.

grant select, insert, update, delete on table public.employee_contracts to authenticated;

drop policy if exists employee_contracts_read_hr on public.employee_contracts;
drop policy if exists employee_contracts_manage_hr on public.employee_contracts;
drop policy if exists employee_contracts_read_super_admin_hrd on public.employee_contracts;
drop policy if exists employee_contracts_manage_super_admin_hrd on public.employee_contracts;

create policy employee_contracts_read_super_admin_hrd
on public.employee_contracts for select to authenticated
using (public.is_hr_admin());

create policy employee_contracts_manage_super_admin_hrd
on public.employee_contracts for all to authenticated
using (public.is_hr_admin())
with check (public.is_hr_admin());

-- Keep the renewal operation consistent with the application access policy.
create or replace function public.renew_employee_contract(
  p_employee_id uuid,
  p_contract_number text,
  p_contract_type text,
  p_start_date date,
  p_end_date date,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_new_id uuid;
  v_active public.employee_contracts%rowtype;
begin
  if not public.is_hr_admin() then
    raise exception 'Akses ditolak. Pembaruan kontrak hanya untuk Super Admin atau HRD.';
  end if;

  if p_employee_id is null or p_start_date is null then
    raise exception 'Karyawan dan tanggal mulai kontrak wajib diisi.';
  end if;
  if p_end_date is not null and p_end_date < p_start_date then
    raise exception 'Tanggal akhir kontrak tidak boleh sebelum tanggal mulai.';
  end if;
  if p_contract_type not in ('PKWT','PKWTT','PROBATION','OTHER') then
    raise exception 'Jenis kontrak tidak valid.';
  end if;

  perform 1 from public.employees where id = p_employee_id for update;
  if not found then raise exception 'Data karyawan tidak ditemukan.'; end if;

  select * into v_active
  from public.employee_contracts
  where employee_id = p_employee_id and status = 'ACTIVE'
  order by start_date desc
  limit 1
  for update;

  if found then
    if p_start_date <= v_active.start_date then
      raise exception 'Tanggal mulai kontrak baru harus lebih baru dari kontrak aktif.';
    end if;
    if v_active.end_date is not null and p_start_date <= v_active.end_date then
      raise exception 'Tanggal mulai kontrak baru harus setelah tanggal akhir kontrak aktif.';
    end if;
    update public.employee_contracts
      set status = case
        when end_date is not null and end_date < current_date then 'ENDED'
        else 'SUPERSEDED'
      end,
      updated_at = now()
    where id = v_active.id;
  end if;

  insert into public.employee_contracts(
    employee_id, contract_number, contract_type, start_date, end_date, notes, status, created_by
  ) values (
    p_employee_id, nullif(trim(p_contract_number), ''), p_contract_type,
    p_start_date, p_end_date, nullif(trim(p_notes), ''), 'ACTIVE', auth.uid()
  ) returning id into v_new_id;

  update public.employees
    set end_date = p_end_date,
        employment_status = 'ACTIVE',
        updated_at = now()
  where id = p_employee_id;

  return v_new_id;
end;
$$;

revoke all on function public.renew_employee_contract(uuid,text,text,date,date,text) from public;
grant execute on function public.renew_employee_contract(uuid,text,text,date,date,text) to authenticated;

