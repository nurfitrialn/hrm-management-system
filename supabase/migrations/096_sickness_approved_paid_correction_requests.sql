-- Approved/paid sickness correction requests.
-- This migration stores a proposed correction separately. It never changes the active sickness row or finalized payroll.
-- The proposal must be verified and approved by follow-up workflow before any future controlled application.

create table if not exists public.sickness_correction_requests (
  id uuid primary key default gen_random_uuid(),
  sickness_record_id uuid not null references public.sickness_records(id) on delete restrict,
  requested_by uuid not null references public.user_profiles(id) on delete restrict,
  requested_by_role text not null,
  reason text not null check (length(btrim(reason)) >= 5),
  before_data jsonb not null,
  proposed_data jsonb not null,
  status text not null default 'PENDING_VERIFICATION'
    check (status in ('PENDING_VERIFICATION','VERIFIED','PENDING_APPROVAL','APPROVED','REJECTED','RETURNED')),
  verifier_id uuid references public.user_profiles(id),
  verified_at timestamptz,
  approver_id uuid references public.user_profiles(id),
  approved_at timestamptz,
  decision_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_sickness_correction_requests_record
  on public.sickness_correction_requests(sickness_record_id,created_at desc);
create index if not exists idx_sickness_correction_requests_status
  on public.sickness_correction_requests(status,created_at);

alter table public.sickness_correction_requests enable row level security;
drop policy if exists sickness_correction_requests_read_hr on public.sickness_correction_requests;
create policy sickness_correction_requests_read_hr on public.sickness_correction_requests
  for select to authenticated using (public.is_hr_admin());
revoke insert,update,delete on public.sickness_correction_requests from authenticated;
grant select on public.sickness_correction_requests to authenticated;

create or replace function public.prevent_sickness_correction_request_mutation()
returns trigger language plpgsql as $$
begin
  raise exception 'Histori pengajuan koreksi sakit bersifat permanen.';
end;
$$;
drop trigger if exists trg_sickness_correction_requests_immutable on public.sickness_correction_requests;
create trigger trg_sickness_correction_requests_immutable
before update or delete on public.sickness_correction_requests
for each row execute function public.prevent_sickness_correction_request_mutation();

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
  if p_sick_category not in ('SKD','WORK_ACCIDENT') then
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

revoke all on function public.request_sickness_record_correction(uuid,date,text,numeric,text,text,text,text) from public;
grant execute on function public.request_sickness_record_correction(uuid,date,text,numeric,text,text,text,text) to authenticated;
