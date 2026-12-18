-- Track whether an employee BPJS assignment was created individually or in bulk.
-- Existing rows remain INDIVIDUAL; no historical payroll rows are changed.
alter table public.employee_salary_components
  add column if not exists assignment_source text not null default 'INDIVIDUAL';

alter table public.employee_salary_components
  drop constraint if exists employee_salary_components_assignment_source_check;

alter table public.employee_salary_components
  add constraint employee_salary_components_assignment_source_check
  check (assignment_source in ('INDIVIDUAL','MASSAL'));

comment on column public.employee_salary_components.assignment_source is
  'Origin of this employee-level salary component assignment: INDIVIDUAL or MASSAL.';

create or replace function public.apply_bpjs_bulk_assignments(p_assignments jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_role text;
  v_item jsonb;
  v_employee_id uuid;
  v_component_id uuid;
  v_amount numeric(14,2);
  v_effective_from date;
  v_component public.salary_components%rowtype;
  v_existing public.employee_salary_components%rowtype;
  v_existing_count integer;
  v_contract_count integer;
  v_next_start date;
  v_new_end date;
  v_assignment_id uuid;
  v_key text;
  v_seen text[] := array[]::text[];
  v_created integer := 0;
  v_updated integer := 0;
  v_before jsonb;
  v_after jsonb;
begin
  select role into v_role
  from public.user_profiles
  where id = auth.uid() and is_active = true;

  if v_role is distinct from 'SUPER_ADMIN'
    and v_role is distinct from 'HRD' then
    raise exception 'Akses ditolak. Pengaturan BPJS massal hanya untuk Super Admin dan HRD.';
  end if;

  if p_assignments is null
    or jsonb_typeof(p_assignments) <> 'array'
    or jsonb_array_length(p_assignments) = 0 then
    raise exception 'Daftar penetapan BPJS massal kosong atau tidak valid.';
  end if;

  for v_item in select value from jsonb_array_elements(p_assignments)
  loop
    v_employee_id := nullif(v_item->>'employee_id','')::uuid;
    v_component_id := nullif(v_item->>'salary_component_id','')::uuid;
    v_amount := nullif(v_item->>'amount','')::numeric;
    v_effective_from := nullif(v_item->>'effective_from','')::date;

    if v_employee_id is null or v_component_id is null
      or v_amount is null or v_amount <= 0 or v_effective_from is null then
      raise exception 'Data karyawan, komponen, nominal, dan tanggal efektif wajib valid.';
    end if;

    v_key := v_employee_id::text || ':' || v_component_id::text;
    if v_key = any(v_seen) then
      raise exception 'Komponen BPJS yang sama dikirim lebih dari sekali untuk satu karyawan.';
    end if;
    v_seen := array_append(v_seen,v_key);

    -- Lock employee and verify there is exactly one active PKWTT contract at effective date.
    perform 1 from public.employees
    where id = v_employee_id and employment_status = 'ACTIVE'
    for update;
    if not found then
      raise exception 'Karyawan % tidak aktif atau tidak ditemukan.', v_employee_id;
    end if;

    perform 1 from public.employee_contracts
    where employee_id = v_employee_id
      and contract_type = 'PKWTT'
      and status = 'ACTIVE'
      and start_date <= v_effective_from
      and (end_date is null or end_date >= v_effective_from)
    for update;

    select count(*) into v_contract_count
    from public.employee_contracts
    where employee_id = v_employee_id
      and contract_type = 'PKWTT'
      and status = 'ACTIVE'
      and start_date <= v_effective_from
      and (end_date is null or end_date >= v_effective_from);

    if v_contract_count <> 1 then
      raise exception 'Karyawan % harus memiliki tepat satu kontrak PKWTT aktif pada tanggal efektif.', v_employee_id;
    end if;

    select * into v_component
    from public.salary_components
    where id = v_component_id
      and code in ('BPJS_KESEHATAN','BPJS_KETENAGAKERJAAN')
      and component_type = 'DEDUCTION'
      and is_active = true;

    if not found then
      raise exception 'Komponen BPJS % tidak valid atau tidak aktif.', v_component_id;
    end if;

    perform 1 from public.employee_salary_components
    where employee_id = v_employee_id
      and salary_component_id = v_component_id
      and effective_from <= v_effective_from
      and (effective_to is null or effective_to >= v_effective_from)
    for update;

    select count(*) into v_existing_count
    from public.employee_salary_components
    where employee_id = v_employee_id
      and salary_component_id = v_component_id
      and effective_from <= v_effective_from
      and (effective_to is null or effective_to >= v_effective_from);

    if v_existing_count > 1 then
      raise exception 'Ditemukan beberapa penetapan aktif untuk karyawan % dan komponen %. Rekonsiliasi dahulu.', v_employee_id, v_component.code;
    end if;

    select min(effective_from) into v_next_start
    from public.employee_salary_components
    where employee_id = v_employee_id
      and salary_component_id = v_component_id
      and effective_from > v_effective_from;

    v_new_end := case when v_next_start is null then null else v_next_start - 1 end;

    if v_existing_count = 1 then
      select * into v_existing
      from public.employee_salary_components
      where employee_id = v_employee_id
        and salary_component_id = v_component_id
        and effective_from <= v_effective_from
        and (effective_to is null or effective_to >= v_effective_from)
      order by effective_from desc
      limit 1;

      v_before := to_jsonb(v_existing);

      if v_existing.effective_from = v_effective_from then
        update public.employee_salary_components
        set amount = v_amount,
            assignment_source = 'MASSAL',
            effective_to = coalesce(v_new_end,v_existing.effective_to)
        where id = v_existing.id;
        v_assignment_id := v_existing.id;
        v_updated := v_updated + 1;

        select to_jsonb(x) into v_after
        from public.employee_salary_components x where x.id = v_assignment_id;
        insert into public.audit_logs(actor_id,action,entity_table,entity_id,before_data,after_data)
        values(auth.uid(),'BPJS_BULK_UPDATE','employee_salary_components',v_assignment_id,v_before,v_after);
      else
        update public.employee_salary_components
        set effective_to = v_effective_from - 1
        where id = v_existing.id;

        select to_jsonb(x) into v_after
        from public.employee_salary_components x where x.id = v_existing.id;
        insert into public.audit_logs(actor_id,action,entity_table,entity_id,before_data,after_data)
        values(auth.uid(),'BPJS_BULK_CLOSE_PREVIOUS','employee_salary_components',v_existing.id,v_before,v_after);

        insert into public.employee_salary_components(
          employee_id,salary_component_id,amount,effective_from,effective_to,assignment_source
        ) values (
          v_employee_id,v_component_id,v_amount,v_effective_from,v_new_end,'MASSAL'
        ) returning id into v_assignment_id;
        v_updated := v_updated + 1;

        select to_jsonb(x) into v_after
        from public.employee_salary_components x where x.id = v_assignment_id;
        insert into public.audit_logs(actor_id,action,entity_table,entity_id,before_data,after_data)
        values(auth.uid(),'BPJS_BULK_CREATE_VERSION','employee_salary_components',v_assignment_id,null,v_after);
      end if;
    else
      insert into public.employee_salary_components(
        employee_id,salary_component_id,amount,effective_from,effective_to,assignment_source
      ) values (
        v_employee_id,v_component_id,v_amount,v_effective_from,v_new_end,'MASSAL'
      ) returning id into v_assignment_id;
      v_created := v_created + 1;

      select to_jsonb(x) into v_after
      from public.employee_salary_components x where x.id = v_assignment_id;
      insert into public.audit_logs(actor_id,action,entity_table,entity_id,before_data,after_data)
      values(auth.uid(),'BPJS_BULK_CREATE','employee_salary_components',v_assignment_id,null,v_after);
    end if;
  end loop;

  return jsonb_build_object(
    'created',v_created,
    'updated',v_updated,
    'skipped',0,
    'failed',0,
    'processed',jsonb_array_length(p_assignments)
  );
end;
$$;

revoke all on function public.apply_bpjs_bulk_assignments(jsonb) from public;
grant execute on function public.apply_bpjs_bulk_assignments(jsonb) to authenticated;

comment on function public.apply_bpjs_bulk_assignments(jsonb) is
  'Atomically applies employee BPJS deductions to selected employees with exactly one active PKWTT contract at the effective date, preserves effective-dated history, and writes audit logs.';
