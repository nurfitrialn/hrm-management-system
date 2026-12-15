-- Make contract renewal atomic and keep contract status/date in sync.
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
  v_role text;
  v_active public.employee_contracts%rowtype;
  v_new_id uuid;
begin
  select role into v_role
  from public.user_profiles
  where id = auth.uid() and is_active = true;
  if v_role is distinct from 'SUPER_ADMIN'
    and v_role is distinct from 'HRD'
    and v_role is distinct from 'ADMIN' then
    raise exception 'Akses ditolak. Pembaruan kontrak hanya untuk Super Admin, Admin, atau HRD.';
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

-- Preserve existing employee end dates as an initial contract term, where present.
insert into public.employee_contracts(employee_id, contract_type, start_date, end_date, status, notes)
select e.id, coalesce(nullif(upper(e.employment_type),''),'OTHER')::text,
       e.join_date, e.end_date,
       case when e.end_date is not null and e.end_date < current_date then 'ENDED' else 'ACTIVE' end,
       'Migrasi awal dari tanggal masuk dan tanggal akhir pada Master Data Karyawan.'
from public.employees e
where e.employment_type in ('PKWT','PKWTT','PROBATION','OTHER')
  and not exists (select 1 from public.employee_contracts c where c.employee_id=e.id);

comment on function public.renew_employee_contract(uuid,text,text,date,date,text) is
'Atomically renews an employee contract, retaining the previous contract as history and updating the employee end date.';
