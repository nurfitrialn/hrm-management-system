-- Atomic, auditable bulk employee import/update by NPK.
-- Existing employee UUIDs and all related operational/payroll rows are preserved.
create or replace function public.bulk_import_employees_from_excel(
  p_rows jsonb,
  p_mode text,
  p_update_fields text[],
  p_source_file text
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor uuid := auth.uid();
  v_role text;
  v_item jsonb;
  v_npk text;
  v_employee_id uuid;
  v_old jsonb;
  v_new jsonb;
  v_batch_id uuid := gen_random_uuid();
  v_seen text[] := array[]::text[];
  v_inserted integer := 0;
  v_updated integer := 0;
  v_unchanged integer := 0;
  v_skipped integer := 0;
  v_allowed_fields text[] := array[
    'full_name','department_id','position_id','placement','transport_distance_km',
    'employment_type','employment_status','join_date'
  ];
  v_changed_fields text[];
begin
  select role into v_role
  from public.user_profiles
  where id = v_actor and is_active = true;

  if v_role is null or v_role not in ('SUPER_ADMIN','HRD') then
    raise exception 'Akses ditolak. Import karyawan hanya dapat dilakukan oleh SUPER_ADMIN atau HRD.';
  end if;

  if p_mode not in ('INSERT_ONLY','UPDATE_ONLY','UPSERT') then
    raise exception 'Mode import tidak valid.';
  end if;

  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'Daftar import kosong atau format tidak valid.';
  end if;

  if jsonb_array_length(p_rows) > 2000 then
    raise exception 'Maksimal 2.000 baris per proses import.';
  end if;

  if exists (
    select 1 from unnest(coalesce(p_update_fields, array[]::text[])) f
    where not (f = any(v_allowed_fields))
  ) then
    raise exception 'Terdapat kolom update yang tidak diizinkan.';
  end if;

  if p_mode <> 'INSERT_ONLY' and coalesce(array_length(p_update_fields,1),0) = 0 then
    raise exception 'Pilih minimal satu kolom yang akan diperbarui.';
  end if;

  for v_item in select value from jsonb_array_elements(p_rows)
  loop
    v_npk := upper(trim(coalesce(v_item->>'npk','')));
    if v_npk = '' then
      raise exception 'NPK wajib diisi pada seluruh baris yang dikirim.';
    end if;
    if v_npk = any(v_seen) then
      raise exception 'NPK duplikat ditemukan dalam satu proses import: %.', v_npk;
    end if;
    v_seen := array_append(v_seen, v_npk);

    v_old := null;
    v_employee_id := null;
    select to_jsonb(e), e.id
      into v_old, v_employee_id
    from public.employees e
    where upper(trim(e.npk)) = v_npk
    for update;

    if v_employee_id is not null then
      if p_mode = 'INSERT_ONLY' then
        v_skipped := v_skipped + 1;
        continue;
      end if;

      v_changed_fields := array[]::text[];
      if 'full_name' = any(p_update_fields) and coalesce(v_item->>'full_name','') <> coalesce(v_old->>'full_name','') then v_changed_fields := array_append(v_changed_fields,'full_name'); end if;
      if 'department_id' = any(p_update_fields) and coalesce(v_item->>'department_id','') <> coalesce(v_old->>'department_id','') then v_changed_fields := array_append(v_changed_fields,'department_id'); end if;
      if 'position_id' = any(p_update_fields) and coalesce(v_item->>'position_id','') <> coalesce(v_old->>'position_id','') then v_changed_fields := array_append(v_changed_fields,'position_id'); end if;
      if 'placement' = any(p_update_fields) and coalesce(v_item->>'placement','') <> coalesce(v_old->>'placement','') then v_changed_fields := array_append(v_changed_fields,'placement'); end if;
      if 'transport_distance_km' = any(p_update_fields) and nullif(trim(coalesce(v_item->>'transport_distance_km','')),'') is not null and nullif(v_item->>'transport_distance_km','')::numeric is distinct from (v_old->>'transport_distance_km')::numeric then v_changed_fields := array_append(v_changed_fields,'transport_distance_km'); end if;
      if 'employment_type' = any(p_update_fields) and coalesce(v_item->>'employment_type','') <> coalesce(v_old->>'employment_type','') then v_changed_fields := array_append(v_changed_fields,'employment_type'); end if;
      if 'employment_status' = any(p_update_fields) and coalesce(v_item->>'employment_status','') <> coalesce(v_old->>'employment_status','') then v_changed_fields := array_append(v_changed_fields,'employment_status'); end if;
      if 'join_date' = any(p_update_fields) and coalesce(v_item->>'join_date','') <> coalesce(v_old->>'join_date','') then v_changed_fields := array_append(v_changed_fields,'join_date'); end if;

      if coalesce(array_length(v_changed_fields,1),0) = 0 then
        v_unchanged := v_unchanged + 1;
        continue;
      end if;

      if 'full_name' = any(v_changed_fields) and trim(coalesce(v_item->>'full_name','')) = '' then
        raise exception 'Nama wajib untuk NPK %.', v_npk;
      end if;
      if 'department_id' = any(v_changed_fields) and nullif(v_item->>'department_id','') is null then
        raise exception 'Departemen wajib untuk NPK %.', v_npk;
      end if;
      if 'position_id' = any(v_changed_fields) and nullif(v_item->>'position_id','') is null then
        raise exception 'Jabatan wajib untuk NPK %.', v_npk;
      end if;
      if 'transport_distance_km' = any(v_changed_fields) and nullif(v_item->>'transport_distance_km','') is not null and (nullif(v_item->>'transport_distance_km','')::numeric < 0 or nullif(v_item->>'transport_distance_km','')::numeric > 500) then
        raise exception 'Jarak transport harus 0–500 km untuk NPK %.', v_npk;
      end if;
      if 'employment_type' = any(v_changed_fields) and coalesce(v_item->>'employment_type','') not in ('DAILY','MONTHLY') then
        raise exception 'Jenis penggajian tidak valid untuk NPK %.', v_npk;
      end if;
      if 'employment_status' = any(v_changed_fields) and coalesce(v_item->>'employment_status','') not in ('ACTIVE','INACTIVE','RESIGNED','CONTRACT_ENDED') then
        raise exception 'Status karyawan tidak valid untuk NPK %.', v_npk;
      end if;

      update public.employees e set
        full_name = case when 'full_name' = any(v_changed_fields) then trim(v_item->>'full_name') else e.full_name end,
        department_id = case when 'department_id' = any(v_changed_fields) then (v_item->>'department_id')::uuid else e.department_id end,
        position_id = case when 'position_id' = any(v_changed_fields) then (v_item->>'position_id')::uuid else e.position_id end,
        placement = case when 'placement' = any(v_changed_fields) then nullif(trim(coalesce(v_item->>'placement','')),'') else e.placement end,
        transport_distance_km = case when 'transport_distance_km' = any(v_changed_fields) then nullif(v_item->>'transport_distance_km','')::numeric else e.transport_distance_km end,
        employment_type = case when 'employment_type' = any(v_changed_fields) then v_item->>'employment_type' else e.employment_type end,
        employment_status = case when 'employment_status' = any(v_changed_fields) then v_item->>'employment_status' else e.employment_status end,
        join_date = case when 'join_date' = any(v_changed_fields) then (v_item->>'join_date')::date else e.join_date end,
        updated_at = now()
      where e.id = v_employee_id
      returning to_jsonb(e) into v_new;

      insert into public.audit_logs(actor_id,action,entity_table,before_data,after_data)
      values (
        v_actor,'BULK_EMPLOYEE_IMPORT_UPDATE','employees',v_old,
        v_new || jsonb_build_object('_import_batch_id',v_batch_id,'_source_file',p_source_file,'_changed_fields',to_jsonb(v_changed_fields))
      );
      v_updated := v_updated + 1;
    else
      if p_mode = 'UPDATE_ONLY' then
        v_skipped := v_skipped + 1;
        continue;
      end if;

      if trim(coalesce(v_item->>'full_name','')) = ''
        or nullif(v_item->>'department_id','') is null
        or nullif(v_item->>'position_id','') is null
        or nullif(v_item->>'join_date','') is null then
        raise exception 'NPK %: nama, departemen, jabatan, dan tanggal masuk wajib untuk karyawan baru.', v_npk;
      end if;
      if nullif(v_item->>'transport_distance_km','') is not null and (nullif(v_item->>'transport_distance_km','')::numeric < 0 or nullif(v_item->>'transport_distance_km','')::numeric > 500) then
        raise exception 'Jarak transport harus 0–500 km untuk NPK %.', v_npk;
      end if;
      if coalesce(v_item->>'employment_type','DAILY') not in ('DAILY','MONTHLY') then
        raise exception 'NPK %: jenis penggajian tidak valid.', v_npk;
      end if;
      if coalesce(v_item->>'employment_status','ACTIVE') not in ('ACTIVE','INACTIVE','RESIGNED','CONTRACT_ENDED') then
        raise exception 'NPK %: status karyawan tidak valid.', v_npk;
      end if;

      insert into public.employees as inserted_employee(
        npk,full_name,email,phone,address,kelurahan,kecamatan,kabupaten_kota,provinsi,
        birth_place,birth_date,nik,placement,transport_distance_km,department_id,position_id,
        employment_type,employment_status,join_date,updated_at
      ) values (
        v_npk,trim(v_item->>'full_name'),nullif(trim(coalesce(v_item->>'email','')),''),
        nullif(trim(coalesce(v_item->>'phone','')),''),nullif(trim(coalesce(v_item->>'address','')),''),
        nullif(trim(coalesce(v_item->>'kelurahan','')),''),nullif(trim(coalesce(v_item->>'kecamatan','')),''),
        nullif(trim(coalesce(v_item->>'kabupaten_kota','')),''),nullif(trim(coalesce(v_item->>'provinsi','')),''),
        nullif(trim(coalesce(v_item->>'birth_place','')),''),nullif(v_item->>'birth_date','')::date,
        nullif(trim(coalesce(v_item->>'nik','')),''),nullif(trim(coalesce(v_item->>'placement','')),''),
        nullif(v_item->>'transport_distance_km','')::numeric,(v_item->>'department_id')::uuid,(v_item->>'position_id')::uuid,
        coalesce(v_item->>'employment_type','DAILY'),coalesce(v_item->>'employment_status','ACTIVE'),
        (v_item->>'join_date')::date,now()
      )
      returning to_jsonb(inserted_employee) into v_new;

      insert into public.audit_logs(actor_id,action,entity_table,before_data,after_data)
      values (
        v_actor,'BULK_EMPLOYEE_IMPORT_INSERT','employees','{}'::jsonb,
        v_new || jsonb_build_object('_import_batch_id',v_batch_id,'_source_file',p_source_file)
      );
      v_inserted := v_inserted + 1;
    end if;
  end loop;

  return jsonb_build_object(
    'success',true,'batch_id',v_batch_id,'inserted',v_inserted,
    'updated',v_updated,'unchanged',v_unchanged,'skipped',v_skipped
  );
end;
$$;

revoke all on function public.bulk_import_employees_from_excel(jsonb,text,text[],text) from public;
grant execute on function public.bulk_import_employees_from_excel(jsonb,text,text[],text) to authenticated;

comment on function public.bulk_import_employees_from_excel(jsonb,text,text[],text) is
'Atomic and auditable bulk employee import/update by NPK. Updates preserve employee UUID and all related attendance, fingerprint, schedule, overtime, payroll, BPJS and compensation rows.';
