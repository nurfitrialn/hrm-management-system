-- Sickness verification and approval workflow.
-- Backward compatible: keep is_approved as the final gate consumed by attendance/payroll.
-- Legacy rows already approved are backfilled as VERIFIED + APPROVED; pending rows remain pending verification.

alter table public.sickness_records
  add column if not exists verification_status text not null default 'PENDING_VERIFICATION'
    check (verification_status in ('PENDING_VERIFICATION','VERIFIED','RETURNED')),
  add column if not exists verification_note text,
  add column if not exists verified_by uuid references public.user_profiles(id),
  add column if not exists verified_at timestamptz,
  add column if not exists approval_status text not null default 'NOT_SUBMITTED'
    check (approval_status in ('NOT_SUBMITTED','PENDING_APPROVAL','APPROVED','REJECTED','RETURNED')),
  add column if not exists approval_note text,
  add column if not exists approval_submitted_by uuid references public.user_profiles(id),
  add column if not exists approval_submitted_at timestamptz,
  add column if not exists decision_by uuid references public.user_profiles(id),
  add column if not exists decision_at timestamptz,
  add column if not exists correction_reason text;

-- Preserve the existing approved decisions as historical finalized approvals.
update public.sickness_records
set verification_status='VERIFIED',
    verified_by=coalesce(verified_by,approved_by),
    verified_at=coalesce(verified_at,approved_at,updated_at),
    approval_status='APPROVED',
    decision_by=coalesce(decision_by,approved_by),
    decision_at=coalesce(decision_at,approved_at,updated_at),
    approval_note=coalesce(approval_note,'Migrasi: catatan telah disetujui sebelum workflow verifikasi terpisah.')
where is_approved=true
  and approval_status='NOT_SUBMITTED';

create index if not exists idx_sickness_verification_month
  on public.sickness_records(verification_status,sick_date);
create index if not exists idx_sickness_approval_month
  on public.sickness_records(approval_status,sick_date);

comment on column public.sickness_records.verification_status is
  'Evidence/data verification stage. VERIFIED alone does not authorize attendance/payroll.';
comment on column public.sickness_records.approval_status is
  'Separate approval workflow. Only APPROVED sets legacy is_approved=true and can flow to attendance/payroll.';

-- A submitted/verified/final record may only be changed through the workflow RPCs.
-- The RPCs perform role checks and append immutable workflow history transactionally.

create table if not exists public.sickness_workflow_logs (
  id uuid primary key default gen_random_uuid(),
  sickness_record_id uuid not null references public.sickness_records(id) on delete restrict,
  action text not null check (action in (
    'CREATED','UPDATED','DELETED','VERIFIED','RETURNED_TO_HRD',
    'SUBMITTED_FOR_APPROVAL','APPROVED','REJECTED','RETURNED_FOR_CORRECTION',
    'RESUBMITTED','PAYMENT_RECORDED'
  )),
  actor_id uuid not null references public.user_profiles(id) on delete restrict,
  actor_role text not null,
  note text,
  before_data jsonb,
  after_data jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_sickness_workflow_logs_record_created
  on public.sickness_workflow_logs(sickness_record_id,created_at);

alter table public.sickness_workflow_logs enable row level security;
drop policy if exists sickness_workflow_logs_read_hr on public.sickness_workflow_logs;
create policy sickness_workflow_logs_read_hr on public.sickness_workflow_logs
  for select to authenticated using (public.is_hr_admin());
revoke insert,update,delete on public.sickness_workflow_logs from authenticated;
grant select on public.sickness_workflow_logs to authenticated;

create or replace function public.prevent_sickness_workflow_log_mutation()
returns trigger language plpgsql as $$
begin
  raise exception 'Riwayat verifikasi dan persetujuan sakit bersifat permanen.';
end;
$$;
drop trigger if exists trg_sickness_workflow_logs_immutable on public.sickness_workflow_logs;
create trigger trg_sickness_workflow_logs_immutable
before update or delete on public.sickness_workflow_logs
for each row execute function public.prevent_sickness_workflow_log_mutation();

create or replace function public.log_sickness_workflow(
  p_record_id uuid,p_action text,p_note text default null,
  p_before jsonb default null,p_after jsonb default null
) returns void
language plpgsql security definer set search_path=public
as $$
begin
  if p_action not in (
    'CREATED','UPDATED','DELETED','VERIFIED','RETURNED_TO_HRD',
    'SUBMITTED_FOR_APPROVAL','APPROVED','REJECTED','RETURNED_FOR_CORRECTION',
    'RESUBMITTED','PAYMENT_RECORDED','CORRECTION_REQUEST_CANCELLED',
    'SICKNESS_RECORD_VOIDED'
  ) then
    raise exception 'Aksi workflow sakit tidak valid.';
  end if;
  insert into public.sickness_workflow_logs(
    sickness_record_id,action,actor_id,actor_role,note,before_data,after_data
  )
  values(p_record_id,p_action,auth.uid(),public.current_app_role(),nullif(btrim(p_note),''),p_before,p_after);
end;
$$;

create or replace function public.verify_sickness_record(p_record_id uuid,p_note text default null)
returns void
language plpgsql security definer set search_path=public
as $$
declare v_role text:=public.current_app_role(); v_row public.sickness_records%rowtype;
begin
  perform set_config('app.sickness_workflow_rpc','verify_sickness_record',true);
  if auth.uid() is null or v_role not in ('SUPER_ADMIN','HRD') then
    raise exception 'Verifikasi catatan sakit hanya dapat dilakukan HRD atau Super Admin.';
  end if;
  select * into v_row from public.sickness_records where id=p_record_id for update;
  if not found then raise exception 'Catatan sakit tidak ditemukan.'; end if;
  if v_row.is_approved or v_row.payment_status='PAID' then
    raise exception 'Catatan yang telah disetujui/dibayar tidak dapat diverifikasi ulang.';
  end if;
  if v_row.verification_status not in ('PENDING_VERIFICATION','RETURNED') then
    raise exception 'Hanya catatan Menunggu Verifikasi atau Dikembalikan yang dapat diverifikasi.';
  end if;
  if v_row.document_path is null or length(btrim(v_row.document_path))=0 then
    raise exception 'Bukti pendukung wajib tersedia sebelum verifikasi.';
  end if;
  if v_row.sick_category='WORK_ACCIDENT' and length(btrim(coalesce(v_row.incident_note,'')))<5 then
    raise exception 'Kronologi kecelakaan kerja wajib lengkap sebelum verifikasi.';
  end if;
  update public.sickness_records
     set verification_status='VERIFIED',verification_note=nullif(btrim(p_note),''),
         verified_by=auth.uid(),verified_at=now(),approval_status='NOT_SUBMITTED',
         approval_note=null,updated_at=now()
   where id=p_record_id;
  perform public.log_sickness_workflow(p_record_id,'VERIFIED',p_note,
    jsonb_build_object('verification_status',v_row.verification_status),
    jsonb_build_object('verification_status','VERIFIED'));
end;
$$;

create or replace function public.return_sickness_to_hrd(p_record_id uuid,p_reason text)
returns void
language plpgsql security definer set search_path=public
as $$
declare v_role text:=public.current_app_role(); v_row public.sickness_records%rowtype;
begin
  perform set_config('app.sickness_workflow_rpc','return_sickness_to_hrd',true);
  if auth.uid() is null or v_role not in ('SUPER_ADMIN','HRD') then raise exception 'Akses ditolak.'; end if;
  if length(btrim(coalesce(p_reason,'')))<5 then raise exception 'Alasan pengembalian minimal 5 karakter.'; end if;
  select * into v_row from public.sickness_records where id=p_record_id for update;
  if not found then raise exception 'Catatan sakit tidak ditemukan.'; end if;
  if v_row.is_approved or v_row.payment_status='PAID' then raise exception 'Catatan final tidak dapat dikembalikan melalui alur ini.'; end if;
  update public.sickness_records set verification_status='RETURNED',verification_note=p_reason,
    approval_status='NOT_SUBMITTED',approval_note=null,updated_at=now() where id=p_record_id;
  perform public.log_sickness_workflow(p_record_id,'RETURNED_TO_HRD',p_reason,
    jsonb_build_object('verification_status',v_row.verification_status),
    jsonb_build_object('verification_status','RETURNED'));
end;
$$;

create or replace function public.submit_sickness_for_approval(p_record_id uuid,p_note text default null)
returns void
language plpgsql security definer set search_path=public
as $$
declare v_role text:=public.current_app_role(); v_row public.sickness_records%rowtype;
begin
  perform set_config('app.sickness_workflow_rpc','submit_sickness_for_approval',true);
  if auth.uid() is null or v_role not in ('SUPER_ADMIN','HRD') then raise exception 'Pengajuan persetujuan hanya dapat dilakukan HRD atau Super Admin.'; end if;
  select * into v_row from public.sickness_records where id=p_record_id for update;
  if not found then raise exception 'Catatan sakit tidak ditemukan.'; end if;
  if v_row.is_approved or v_row.payment_status='PAID' then raise exception 'Catatan sudah final.'; end if;
  if v_row.verification_status<>'VERIFIED' then raise exception 'Catatan harus Terverifikasi sebelum diajukan untuk persetujuan.'; end if;
  update public.sickness_records set approval_status='PENDING_APPROVAL',
    approval_submitted_by=auth.uid(),approval_submitted_at=now(),approval_note=nullif(btrim(p_note),''),updated_at=now()
   where id=p_record_id;
  perform public.log_sickness_workflow(p_record_id,'SUBMITTED_FOR_APPROVAL',p_note,
    jsonb_build_object('approval_status',v_row.approval_status),
    jsonb_build_object('approval_status','PENDING_APPROVAL'));
end;
$$;

create or replace function public.decide_sickness_approval(p_record_id uuid,p_decision text,p_note text default null)
returns void
language plpgsql security definer set search_path=public
as $$
declare v_role text:=public.current_app_role(); v_row public.sickness_records%rowtype; v_new_status text;
begin
  perform set_config('app.sickness_workflow_rpc','decide_sickness_approval',true);
  -- Current production roles have no separate APPROVER role: final approval is SUPER_ADMIN only.
  if auth.uid() is null or v_role<>'SUPER_ADMIN' then raise exception 'Persetujuan akhir/penolakan hanya dapat dilakukan SUPER_ADMIN.'; end if;
  if p_decision not in ('APPROVED','REJECTED','RETURNED') then raise exception 'Keputusan tidak valid.'; end if;
  if p_decision in ('REJECTED','RETURNED') and length(btrim(coalesce(p_note,'')))<5 then
    raise exception 'Alasan penolakan/pengembalian minimal 5 karakter.';
  end if;
  select * into v_row from public.sickness_records where id=p_record_id for update;
  if not found then raise exception 'Catatan sakit tidak ditemukan.'; end if;
  if v_row.is_approved or v_row.payment_status='PAID' then raise exception 'Catatan telah final.'; end if;
  if v_row.verification_status<>'VERIFIED' or v_row.approval_status<>'PENDING_APPROVAL' then
    raise exception 'Hanya catatan terverifikasi dan menunggu persetujuan yang dapat diputuskan.';
  end if;
  if p_decision='APPROVED' then
    v_new_status:='APPROVED';
    update public.sickness_records set approval_status='APPROVED',is_approved=true,
      approved_by=auth.uid(),approved_at=now(),decision_by=auth.uid(),decision_at=now(),
      approval_note=nullif(btrim(p_note),''),updated_at=now() where id=p_record_id;
  elsif p_decision='REJECTED' then
    v_new_status:='REJECTED';
    update public.sickness_records set approval_status='REJECTED',is_approved=false,
      decision_by=auth.uid(),decision_at=now(),approval_note=p_note,updated_at=now() where id=p_record_id;
  else
    v_new_status:='RETURNED';
    update public.sickness_records set approval_status='RETURNED',is_approved=false,
      decision_by=auth.uid(),decision_at=now(),approval_note=p_note,
      verification_status='RETURNED',verification_note=p_note,updated_at=now() where id=p_record_id;
  end if;
  perform public.log_sickness_workflow(p_record_id,
    case when p_decision='APPROVED' then 'APPROVED' when p_decision='REJECTED' then 'REJECTED' else 'RETURNED_FOR_CORRECTION' end,
    p_note,jsonb_build_object('approval_status',v_row.approval_status),
    jsonb_build_object('approval_status',v_new_status,'is_approved',p_decision='APPROVED'));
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
  if p_sick_category not in ('SKD','WORK_ACCIDENT') then raise exception 'Kategori sakit tidak valid.'; end if;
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
    is_approved=false,approved_by=null,approved_at=null,payment_status='PENDING',payroll_treatment=null,
    paid_in_month=null,correction_reason=p_reason,updated_at=now()
   where id=p_record_id;
  perform public.log_sickness_workflow(p_record_id,'RESUBMITTED',p_reason,
    jsonb_build_object('approval_status',v_row.approval_status,'verification_status',v_row.verification_status),
    jsonb_build_object('approval_status','NOT_SUBMITTED','verification_status','PENDING_VERIFICATION'));
end;
$$;

-- A verified/approved/paid record may not be mutated directly through table writes.
-- Verified/final records cannot be changed directly by the client.
-- Only the explicitly named SECURITY DEFINER RPCs may pass this guard.
create or replace function public.guard_sickness_workflow_mutation()
returns trigger language plpgsql set search_path=public as $$
declare v_rpc text := current_setting('app.sickness_workflow_rpc', true);
begin
  if tg_op='DELETE' then
    if old.is_approved or old.payment_status='PAID'
       or old.verification_status='VERIFIED'
       or old.approval_status in ('PENDING_APPROVAL','APPROVED') then
      raise exception 'Catatan terverifikasi/diajukan/disetujui/dibayar tidak dapat dihapus langsung.';
    end if;
    return old;
  end if;
  if old.is_approved or old.payment_status='PAID'
     or old.verification_status='VERIFIED'
     or old.approval_status in ('PENDING_APPROVAL','APPROVED') then
    if v_rpc not in (
      'verify_sickness_record',
      'return_sickness_to_hrd',
      'submit_sickness_for_approval',
      'decide_sickness_approval',
      'correct_rejected_sickness_record',
      'void_paid_sickness_record'
    ) then
      raise exception 'Catatan terverifikasi/diajukan/disetujui/dibayar hanya dapat diubah melalui RPC workflow resmi.';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_guard_sickness_workflow_mutation on public.sickness_records;
create trigger trg_guard_sickness_workflow_mutation
before update or delete on public.sickness_records
for each row execute function public.guard_sickness_workflow_mutation();

-- RPCs mutate records with the owner role while preserving history and atomic audit.
revoke all on function public.log_sickness_workflow(uuid,text,text,jsonb,jsonb) from public;
revoke all on function public.verify_sickness_record(uuid,text) from public;
revoke all on function public.return_sickness_to_hrd(uuid,text) from public;
revoke all on function public.submit_sickness_for_approval(uuid,text) from public;
revoke all on function public.decide_sickness_approval(uuid,text,text) from public;
revoke all on function public.correct_rejected_sickness_record(uuid,date,text,numeric,text,text,text,text) from public;
grant execute on function public.verify_sickness_record(uuid,text) to authenticated;
grant execute on function public.return_sickness_to_hrd(uuid,text) to authenticated;
grant execute on function public.submit_sickness_for_approval(uuid,text) to authenticated;
grant execute on function public.decide_sickness_approval(uuid,text,text) to authenticated;
grant execute on function public.correct_rejected_sickness_record(uuid,date,text,numeric,text,text,text,text) to authenticated;


-- Cancellations are append-only workflow actions. Never delete correction proposals
-- or paid sickness records; preserve the payroll payment state and its history.
create or replace function public.cancel_sickness_correction_request(
  p_request_id uuid,
  p_reason text
) returns void
language plpgsql security definer set search_path=public
as $$
declare
  v_role text := public.current_app_role();
  v_request public.sickness_correction_requests%rowtype;
begin
  if auth.uid() is null or v_role not in ('SUPER_ADMIN','HRD') then
    raise exception 'Hanya HRD/SUPER_ADMIN dapat membatalkan pengajuan koreksi.';
  end if;
  if length(btrim(coalesce(p_reason,''))) < 5 then
    raise exception 'Alasan pembatalan minimal 5 karakter.';
  end if;

  select * into v_request
    from public.sickness_correction_requests
   where id=p_request_id
   for update;
  if not found then raise exception 'Pengajuan koreksi tidak ditemukan.'; end if;
  if v_request.status not in ('PENDING_VERIFICATION','VERIFIED','PENDING_APPROVAL') then
    raise exception 'Hanya pengajuan koreksi aktif yang dapat dibatalkan.';
  end if;

  -- Keep the immutable proposal row intact; cancellation is recorded in sickness workflow
  -- history so the immutable table's protection remains in force.
  perform public.log_sickness_workflow(
    v_request.sickness_record_id,
    'CORRECTION_REQUEST_CANCELLED',
    btrim(p_reason),
    jsonb_build_object('correction_request_id',p_request_id,'status',v_request.status),
    jsonb_build_object('correction_request_id',p_request_id,'status','CANCELLED')
  );

  -- The correction-request table is deliberately immutable. Its status is not mutated;
  -- a separate cancellation table is the authoritative state for active-request checks.
end;
$$;

create table if not exists public.sickness_correction_request_cancellations (
  request_id uuid primary key references public.sickness_correction_requests(id) on delete restrict,
  cancelled_by uuid not null references public.user_profiles(id) on delete restrict,
  cancelled_by_role text not null,
  reason text not null check(length(btrim(reason)) >= 5),
  cancelled_at timestamptz not null default now()
);
alter table public.sickness_correction_request_cancellations enable row level security;
drop policy if exists sickness_correction_request_cancellations_read_hr on public.sickness_correction_request_cancellations;
create policy sickness_correction_request_cancellations_read_hr on public.sickness_correction_request_cancellations
  for select to authenticated using(public.is_hr_admin());
revoke insert,update,delete on public.sickness_correction_request_cancellations from authenticated;
grant select on public.sickness_correction_request_cancellations to authenticated;

create or replace function public.cancel_sickness_correction_request(
  p_request_id uuid,
  p_reason text
) returns void
language plpgsql security definer set search_path=public
as $$
declare
  v_role text := public.current_app_role();
  v_request public.sickness_correction_requests%rowtype;
begin
  if auth.uid() is null or v_role not in ('SUPER_ADMIN','HRD') then
    raise exception 'Hanya HRD/SUPER_ADMIN dapat membatalkan pengajuan koreksi.';
  end if;
  if length(btrim(coalesce(p_reason,''))) < 5 then
    raise exception 'Alasan pembatalan minimal 5 karakter.';
  end if;
  select * into v_request from public.sickness_correction_requests
   where id=p_request_id for update;
  if not found then raise exception 'Pengajuan koreksi tidak ditemukan.'; end if;
  if v_request.status not in ('PENDING_VERIFICATION','VERIFIED','PENDING_APPROVAL') then
    raise exception 'Pengajuan koreksi tidak lagi aktif.';
  end if;
  insert into public.sickness_correction_request_cancellations(request_id,cancelled_by,cancelled_by_role,reason)
  values(p_request_id,auth.uid(),v_role,btrim(p_reason));
  perform public.log_sickness_workflow(
    v_request.sickness_record_id,'CORRECTION_REQUEST_CANCELLED',btrim(p_reason),
    jsonb_build_object('correction_request_id',p_request_id,'status',v_request.status),
    jsonb_build_object('correction_request_id',p_request_id,'status','CANCELLED')
  );
end;
$$;
revoke all on function public.cancel_sickness_correction_request(uuid,text) from public;
grant execute on function public.cancel_sickness_correction_request(uuid,text) to authenticated;

create or replace function public.void_paid_sickness_record(
  p_record_id uuid,
  p_reason text
) returns void
language plpgsql security definer set search_path=public
as $$
declare
  v_role text := public.current_app_role();
  v_row public.sickness_records%rowtype;
begin
  perform set_config('app.sickness_workflow_rpc','void_paid_sickness_record',true);
  if auth.uid() is null or v_role not in ('SUPER_ADMIN','HRD') then
    raise exception 'Hanya HRD/SUPER_ADMIN dapat membatalkan catatan sakit.';
  end if;
  if length(btrim(coalesce(p_reason,''))) < 5 then
    raise exception 'Alasan pembatalan minimal 5 karakter.';
  end if;
  select * into v_row from public.sickness_records where id=p_record_id for update;
  if not found then raise exception 'Catatan sakit tidak ditemukan.'; end if;
  if not (v_row.is_approved or v_row.approval_status='APPROVED' or v_row.payment_status='PAID') then
    raise exception 'RPC ini hanya untuk catatan yang telah disetujui atau dibayar.';
  end if;
  if exists(select 1 from public.payroll_periods pp
    where v_row.sick_date between pp.start_date and pp.end_date
      and pp.status in ('APPROVED','PAID','CLOSED')) then
    raise exception 'Catatan terhubung dengan periode payroll final. Pembatalan operasional ditolak; perlu proses payroll adjustment resmi.';
  end if;
  update public.sickness_records
     set is_approved=false,
         approval_status='RETURNED',
         approval_note='Dibatalkan secara administratif: '||btrim(p_reason),
         verification_status='RETURNED',
         verification_note='Dibatalkan secara administratif.',
         updated_at=now()
   where id=p_record_id;
  perform public.log_sickness_workflow(
    p_record_id,'SICKNESS_RECORD_VOIDED',btrim(p_reason),
    jsonb_build_object('is_approved',v_row.is_approved,'approval_status',v_row.approval_status,
      'payment_status',v_row.payment_status,'paid_in_month',v_row.paid_in_month),
    jsonb_build_object('is_approved',false,'approval_status','RETURNED',
      'payment_status',v_row.payment_status,'paid_in_month',v_row.paid_in_month,
      'voided',true,'payroll_payment_history_preserved',true)
  );
end;
$$;
revoke all on function public.void_paid_sickness_record(uuid,text) from public;
grant execute on function public.void_paid_sickness_record(uuid,text) to authenticated;

notify pgrst,'reload schema';
