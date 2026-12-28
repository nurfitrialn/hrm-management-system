-- Add an explicit unpaid sickness category without changing any existing records.
-- SICK_UNPAID always carries payment_status/payroll_treatment = UNPAID from the application layer.
alter table public.sickness_records
  drop constraint if exists sickness_records_sick_category_check;
alter table public.sickness_records
  add constraint sickness_records_sick_category_check
  check (sick_category in ('SKD','SICK_UNPAID','WORK_ACCIDENT'));

-- Enforce the unpaid rule at the database boundary, not only in the form.
create or replace function public.enforce_sickness_unpaid_category()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.sick_category = 'SICK_UNPAID' then
    if new.payment_status = 'PAID' then
      raise exception 'Kategori Sakit Tanpa SKD tidak boleh dibayar.';
    end if;
    new.payment_status := 'UNPAID';
    new.payroll_treatment := 'UNPAID';
    new.paid_in_month := null;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_enforce_sickness_unpaid_category on public.sickness_records;
create trigger trg_enforce_sickness_unpaid_category
before insert or update of sick_category,payment_status,payroll_treatment,paid_in_month
on public.sickness_records
for each row execute function public.enforce_sickness_unpaid_category();

-- Keep correction proposals and corrected rejected rows compatible with the new category.
create or replace function public.request_sickness_record_correction(
  p_record_id uuid,
  p_sick_date date,
  p_sick_category text,
  p_days numeric,
  p_diagnosis_note text,
  p_incident_note text,
  p_document_path text,
  p_reason text
) returns uuid
language plpgsql security definer set search_path=public
as $$
declare
  v_role text := public.current_app_role();
  v_row public.sickness_records%rowtype;
  v_request_id uuid;
  v_requires_payroll_adjustment boolean;
begin
  if auth.uid() is null or v_role not in ('SUPER_ADMIN','HRD') then
    raise exception 'Hanya HRD/SUPER_ADMIN dapat mengajukan koreksi.';
  end if;
  if length(btrim(coalesce(p_reason,''))) < 5 then
    raise exception 'Alasan koreksi minimal 5 karakter.';
  end if;
  if p_sick_date is null or p_days is null or p_days <= 0 or p_days > 31 then
    raise exception 'Tanggal atau durasi koreksi tidak valid.';
  end if;
  if p_sick_category not in ('SKD','SICK_UNPAID','WORK_ACCIDENT') then
    raise exception 'Kategori sakit tidak valid.';
  end if;
  if p_sick_category='SKD' and p_days > 1 then
    raise exception 'SKD maksimal satu hari per catatan.';
  end if;
  if p_sick_category='WORK_ACCIDENT' and length(btrim(coalesce(p_incident_note,''))) < 5 then
    raise exception 'Kronologi kecelakaan kerja wajib diisi.';
  end if;

  select * into v_row from public.sickness_records where id=p_record_id for update;
  if not found then raise exception 'Catatan sakit tidak ditemukan.'; end if;
  if not (v_row.is_approved or v_row.approval_status='APPROVED' or v_row.payment_status='PAID') then
    raise exception 'Koreksi khusus hanya berlaku untuk catatan yang telah disetujui atau dibayar.';
  end if;

  if exists (
    select 1 from public.sickness_correction_requests
    where sickness_record_id=p_record_id
      and status in ('PENDING_VERIFICATION','VERIFIED','PENDING_APPROVAL')
  ) then
    raise exception 'Masih ada pengajuan koreksi aktif untuk catatan ini.';
  end if;

  select exists (
    select 1 from public.payroll_periods pp
    where (v_row.sick_date between pp.start_date and pp.end_date
       or p_sick_date between pp.start_date and pp.end_date)
      and pp.status in ('APPROVED','PAID','CLOSED')
  ) into v_requires_payroll_adjustment;

  insert into public.sickness_correction_requests(
    sickness_record_id,requested_by,requested_by_role,reason,before_data,proposed_data
  ) values (
    p_record_id,auth.uid(),v_role,btrim(p_reason),
    to_jsonb(v_row),
    jsonb_build_object(
      'sick_date',p_sick_date,
      'sick_category',p_sick_category,
      'days',p_days,
      'diagnosis_note',nullif(btrim(p_diagnosis_note),''),
      'incident_note',case when p_sick_category='WORK_ACCIDENT' then nullif(btrim(p_incident_note),'') else null end,
      'document_path',p_document_path,
      'requires_payroll_adjustment',v_requires_payroll_adjustment
    )
  ) returning id into v_request_id;

  perform public.log_sickness_workflow(
    p_record_id,'UPDATED',
    'Pengajuan koreksi dibuat: '||btrim(p_reason),
    jsonb_build_object('correction_request_id',v_request_id,'record_unchanged',true),
    jsonb_build_object('correction_request_id',v_request_id,'status','PENDING_VERIFICATION')
  );
  return v_request_id;
end;
$$;


create or replace function public.correct_rejected_sickness_record(
  p_record_id uuid,p_sick_date date,p_sick_category text,p_days numeric,
  p_diagnosis_note text,p_incident_note text,p_document_path text,p_reason text
) returns void
language plpgsql security definer set search_path=public
as $$
declare v_role text:=public.current_app_role(); v_row public.sickness_records%rowtype;
begin
  perform set_config('app.sickness_workflow_rpc','correct_rejected_sickness_record',true);
  if auth.uid() is null or v_role not in ('SUPER_ADMIN','HRD') then raise exception 'Akses koreksi ditolak.'; end if;
  if length(btrim(coalesce(p_reason,'')))<5 then raise exception 'Alasan koreksi minimal 5 karakter.'; end if;
  if p_days is null or p_days<=0 or p_days>31 then raise exception 'Durasi sakit tidak valid.'; end if;
  if p_sick_category not in ('SKD','SICK_UNPAID','WORK_ACCIDENT') then raise exception 'Kategori sakit tidak valid.'; end if;
  if p_sick_category='SKD' and p_days>1 then raise exception 'SKD maksimal satu hari dalam satu catatan.'; end if;
  if p_sick_category='WORK_ACCIDENT' and length(btrim(coalesce(p_incident_note,'')))<5 then raise exception 'Kronologi kecelakaan kerja wajib diisi.'; end if;
  select * into v_row from public.sickness_records where id=p_record_id for update;
  if not found then raise exception 'Catatan sakit tidak ditemukan.'; end if;
  if v_row.approval_status not in ('REJECTED','RETURNED') or v_row.is_approved or v_row.payment_status='PAID' then
    raise exception 'Hanya catatan ditolak/dikembalikan yang dapat dikoreksi melalui alur ini.';
  end if;
  if exists(select 1 from public.payroll_periods pp where p_sick_date between pp.start_date and pp.end_date and pp.status in ('APPROVED','PAID','CLOSED')) then
    raise exception 'Tanggal koreksi terkait periode payroll final.';
  end if;
  update public.sickness_records set sick_date=p_sick_date,sick_category=p_sick_category,days=p_days,
    diagnosis_note=nullif(btrim(p_diagnosis_note),''),incident_note=case when p_sick_category='WORK_ACCIDENT' then nullif(btrim(p_incident_note),'') else null end,
    document_path=p_document_path,verification_status='PENDING_VERIFICATION',verification_note=null,
    verified_by=null,verified_at=null,approval_status='NOT_SUBMITTED',approval_note=null,
    approval_submitted_by=null,approval_submitted_at=null,decision_by=null,decision_at=null,
    is_approved=false,approved_by=null,approved_at=null,
    payment_status=case when p_sick_category='SICK_UNPAID' then 'UNPAID' else 'PENDING' end,
    payroll_treatment=case when p_sick_category='SICK_UNPAID' then 'UNPAID' else null end,
    paid_in_month=null,correction_reason=p_reason,updated_at=now()
   where id=p_record_id;
  perform public.log_sickness_workflow(p_record_id,'RESUBMITTED',p_reason,
    jsonb_build_object('approval_status',v_row.approval_status,'verification_status',v_row.verification_status),
    jsonb_build_object('approval_status','NOT_SUBMITTED','verification_status','PENDING_VERIFICATION'));
end;
$$;


comment on column public.sickness_records.sick_category is
  'SKD = sick with certificate; SICK_UNPAID = sick without SKD and unpaid; WORK_ACCIDENT = work-related accident.';

notify pgrst, 'reload schema';
