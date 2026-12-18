-- Safe contract creation and renewal diagnostics for every employment contract type.
-- Does not update existing employee or contract history rows.

create or replace function public.create_initial_employee_contract(
  p_employee_id uuid,
  p_contract_number text,
  p_contract_type text,
  p_start_date date,
  p_end_date date default null,
  p_notes text default null,
  p_project text default null,
  p_document_path text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_new_id uuid;
  v_active_count integer;
begin
  if not public.is_hr_admin() then
    raise exception 'Akses ditolak. Hanya Super Admin dan HRD yang dapat mencatat kontrak.';
  end if;

  if p_employee_id is null or p_start_date is null then
    raise exception 'Karyawan dan tanggal mulai kontrak wajib diisi.';
  end if;

  if p_contract_type not in ('PKWT','PKWTT','PHL','PROBATION','OTHER') then
    raise exception 'Jenis kontrak tidak valid.';
  end if;

  if p_contract_type = 'PKWTT' and p_end_date is not null then
    raise exception 'Kontrak PKWTT tidak boleh memiliki tanggal akhir kecuali kebijakan atau dokumen legal mengharuskannya.';
  end if;

  if p_end_date is not null and p_end_date < p_start_date then
    raise exception 'Tanggal akhir kontrak tidak boleh sebelum tanggal mulai.';
  end if;

  if p_contract_type = 'PKWTT' and p_end_date is not null then
    raise exception 'Kontrak PKWTT tidak boleh memiliki tanggal akhir kecuali kebijakan atau dokumen legal mengharuskannya.';
  end if;

  perform 1 from public.employees
  where id = p_employee_id and employment_status = 'ACTIVE'
  for update;

  if not found then
    raise exception 'Karyawan tidak ditemukan atau tidak berstatus aktif.';
  end if;

  select count(*) into v_active_count
  from public.employee_contracts
  where employee_id = p_employee_id and status = 'ACTIVE';

  if v_active_count > 0 then
    raise exception 'Karyawan sudah memiliki kontrak ACTIVE. Gunakan proses perpanjangan atau periksa riwayat kontrak; sistem tidak akan membuat kontrak ganda.';
  end if;

  insert into public.employee_contracts(
    employee_id,contract_number,contract_type,start_date,end_date,notes,project,document_path,status,created_by
  ) values (
    p_employee_id,nullif(trim(p_contract_number),''),p_contract_type,p_start_date,p_end_date,
    nullif(trim(p_notes),''),nullif(trim(p_project),''),p_document_path,'ACTIVE',auth.uid()
  ) returning id into v_new_id;

  insert into public.audit_logs(actor_id,action,entity_table,entity_id,before_data,after_data)
  values(
    auth.uid(),
    'CREATE_INITIAL_EMPLOYEE_CONTRACT',
    'employee_contracts',
    v_new_id,
    null,
    jsonb_build_object(
      'employee_id',p_employee_id,
      'contract_type',p_contract_type,
      'contract_number',nullif(trim(p_contract_number),''),
      'start_date',p_start_date,
      'end_date',p_end_date,
      'project',nullif(trim(p_project),''),
      'document_path',p_document_path,
      'created_at',now()
    )
  );

  return v_new_id;
end;
$$;

revoke all on function public.create_initial_employee_contract(uuid,text,text,date,date,text,text,text) from public;
grant execute on function public.create_initial_employee_contract(uuid,text,text,date,date,text,text,text) to authenticated;

comment on function public.create_initial_employee_contract(uuid,text,text,date,date,text,text,text) is
'Creates the first active employee contract without treating it as a renewal. Enforces HR access, PKWTT open-ended date rule, duplicate-active protection, and audit logging.';

-- Keep the existing renewal RPC atomic, but reject multiple active contracts explicitly.
create or replace function public.renew_employee_contract(
  p_employee_id uuid,
  p_contract_number text,
  p_contract_type text,
  p_start_date date,
  p_end_date date,
  p_notes text default null,
  p_project text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_active public.employee_contracts%rowtype;
  v_new_id uuid;
  v_active_count integer;
begin
  if not public.is_hr_admin() then
    raise exception 'Akses ditolak. Hanya Super Admin dan HRD yang dapat memperbarui kontrak.';
  end if;

  if p_employee_id is null or p_start_date is null then
    raise exception 'Karyawan dan tanggal mulai kontrak wajib diisi.';
  end if;

  if p_contract_type not in ('PKWT','PKWTT','PHL','PROBATION','OTHER') then
    raise exception 'Jenis kontrak tidak valid.';
  end if;

  if p_end_date is not null and p_end_date < p_start_date then
    raise exception 'Tanggal akhir kontrak tidak boleh sebelum tanggal mulai.';
  end if;

  if p_contract_type = 'PKWTT' and p_end_date is not null then
    raise exception 'Kontrak PKWTT tidak boleh memiliki tanggal akhir kecuali kebijakan atau dokumen legal mengharuskannya.';
  end if;

  perform 1 from public.employees
  where id = p_employee_id and employment_status = 'ACTIVE'
  for update;

  if not found then
    raise exception 'Karyawan tidak ditemukan atau tidak berstatus aktif.';
  end if;

  select count(*) into v_active_count
  from public.employee_contracts
  where employee_id = p_employee_id and status = 'ACTIVE';

  if v_active_count <> 1 then
    raise exception 'Perpanjangan membutuhkan tepat satu kontrak ACTIVE. Ditemukan %; periksa riwayat sebelum mencoba kembali.',v_active_count;
  end if;

  select * into v_active
  from public.employee_contracts
  where employee_id = p_employee_id and status = 'ACTIVE'
  for update;

  if p_start_date <= v_active.start_date then
    raise exception 'Tanggal mulai kontrak baru (%) harus lebih baru dari tanggal mulai kontrak aktif (%) dengan jenis kontrak %.',
      p_start_date,v_active.start_date,v_active.contract_type;
  end if;

  if v_active.end_date is not null and p_start_date <= v_active.end_date then
    raise exception 'Tanggal mulai kontrak baru (%) harus setelah tanggal akhir kontrak aktif (%).',
      p_start_date,v_active.end_date;
  end if;

  update public.employee_contracts
  set status = case
      when end_date is not null and end_date < current_date then 'ENDED'
      else 'SUPERSEDED'
    end,
    updated_at = now()
  where id = v_active.id;

  insert into public.employee_contracts(
    employee_id,contract_number,contract_type,start_date,end_date,notes,project,status,created_by
  ) values (
    p_employee_id,nullif(trim(p_contract_number),''),p_contract_type,p_start_date,p_end_date,
    nullif(trim(p_notes),''),nullif(trim(p_project),''),'ACTIVE',auth.uid()
  ) returning id into v_new_id;

  update public.employees
  set end_date = p_end_date,
      employment_status = 'ACTIVE',
      updated_at = now()
  where id = p_employee_id;

  insert into public.audit_logs(actor_id,action,entity_table,entity_id,before_data,after_data)
  values(
    auth.uid(),
    'RENEW_EMPLOYEE_CONTRACT',
    'employee_contracts',
    v_new_id,
    to_jsonb(v_active),
    (select to_jsonb(c) from public.employee_contracts c where c.id = v_new_id)
  );

  return v_new_id;
end;
$$;

revoke all on function public.renew_employee_contract(uuid,text,text,date,date,text,text) from public;
revoke all on function public.renew_employee_contract(uuid,text,text,date,date,text) from public;
grant execute on function public.renew_employee_contract(uuid,text,text,date,date,text,text) to authenticated;

comment on function public.renew_employee_contract(uuid,text,text,date,date,text,text) is
'Atomically renews one active employee contract, retains prior history, validates contract dates and type, and records an audit entry. Supports PKWT, PKWTT, PHL, Probation, and Other.';
