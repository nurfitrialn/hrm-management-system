-- Payroll Processing + Approval workflow (Stages 7 and 8).
-- Append-only payroll snapshots; approved runs cannot be edited in-place.

alter table public.payroll_runs
  add column if not exists reviewed_by uuid references auth.users(id) on delete set null,
  add column if not exists reviewed_at timestamptz,
  add column if not exists review_note text,
  add column if not exists rejected_by uuid references auth.users(id) on delete set null,
  add column if not exists rejected_at timestamptz,
  add column if not exists rejection_note text,
  add column if not exists snapshot_hash text,
  add column if not exists source_snapshot jsonb not null default '{}'::jsonb,
  add column if not exists total_employees integer not null default 0,
  add column if not exists total_earnings numeric(16,2) not null default 0,
  add column if not exists total_deductions numeric(16,2) not null default 0,
  add column if not exists total_net_pay numeric(16,2) not null default 0;

alter table public.payroll_details
  add column if not exists employee_name_snapshot text,
  add column if not exists employee_npk_snapshot text,
  add column if not exists department_snapshot text,
  add column if not exists position_snapshot text,
  add column if not exists gross_pay numeric(14,2) not null default 0;

alter table public.payroll_line_items
  add column if not exists quantity numeric(14,4),
  add column if not exists rate numeric(14,4),
  add column if not exists source_record_id uuid,
  add column if not exists calculation_snapshot jsonb not null default '{}'::jsonb;

create table if not exists public.payroll_run_approvals (
  id uuid primary key default gen_random_uuid(),
  payroll_run_id uuid not null references public.payroll_runs(id) on delete restrict,
  action text not null check (action in ('PROCESSED','SUBMITTED_FOR_REVIEW','REVIEWED','REJECTED','APPROVED','PAID','CLOSED','ADJUSTMENT_CREATED')),
  actor_id uuid not null references auth.users(id) on delete restrict,
  actor_role text not null check (actor_role in ('SUPER_ADMIN','HRD')),
  note text,
  before_status text,
  after_status text,
  created_at timestamptz not null default now()
);
create index if not exists payroll_run_approvals_run_created_idx
  on public.payroll_run_approvals(payroll_run_id,created_at);

create table if not exists public.payroll_adjustments (
  id uuid primary key default gen_random_uuid(),
  source_payroll_run_id uuid not null references public.payroll_runs(id) on delete restrict,
  adjustment_payroll_run_id uuid not null references public.payroll_runs(id) on delete restrict,
  reason text not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique(source_payroll_run_id,adjustment_payroll_run_id)
);

create unique index if not exists payroll_one_active_run_per_period_idx
  on public.payroll_runs(payroll_period_id)
  where status in ('DRAFT','CALCULATED','REVIEWED','APPROVED','PAID','CLOSED');

alter table public.payroll_run_approvals enable row level security;
alter table public.payroll_adjustments enable row level security;

drop policy if exists payroll_run_approvals_read_staff on public.payroll_run_approvals;
create policy payroll_run_approvals_read_staff
  on public.payroll_run_approvals for select to authenticated
  using (public.is_payroll_staff());

drop policy if exists payroll_run_approvals_insert_staff on public.payroll_run_approvals;
create policy payroll_run_approvals_insert_staff
  on public.payroll_run_approvals for insert to authenticated
  with check (
    public.is_payroll_staff()
    and actor_id=auth.uid()
    and actor_role=public.current_app_role()
  );

drop policy if exists payroll_adjustments_staff on public.payroll_adjustments;
create policy payroll_adjustments_staff
  on public.payroll_adjustments for all to authenticated
  using (public.is_payroll_staff())
  with check (public.is_payroll_staff());

grant select,insert on public.payroll_run_approvals to authenticated;
grant select,insert on public.payroll_adjustments to authenticated;
grant select,insert,update on public.payroll_runs to authenticated;
grant select,insert,update on public.payroll_details to authenticated;
grant select,insert on public.payroll_line_items to authenticated;

create or replace function public.process_payroll_run(p_payroll_period_id uuid)
returns uuid
language plpgsql
security definer
set search_path=public
as $$
declare
  v_user uuid := auth.uid();
  v_role text := public.current_app_role();
  v_period public.payroll_periods%rowtype;
  v_run_id uuid;
  v_run_number integer;
  v_duplicate_count integer;
begin
  if v_user is null or v_role not in ('SUPER_ADMIN','HRD') then
    raise exception 'Hanya HRD atau Super Admin yang dapat memproses payroll.';
  end if;

  select * into v_period
  from public.payroll_periods
  where id=p_payroll_period_id
  for update;
  if not found then raise exception 'Periode payroll tidak ditemukan.'; end if;
  if v_period.status not in ('OPEN','PROCESSING') then
    raise exception 'Periode tidak dapat diproses dari status %.',v_period.status;
  end if;

  select count(*) into v_duplicate_count
  from public.payroll_runs
  where payroll_period_id=p_payroll_period_id
    and status in ('DRAFT','CALCULATED','REVIEWED','APPROVED','PAID','CLOSED');
  if v_duplicate_count>0 then
    raise exception 'Periode ini sudah memiliki payroll run aktif. Gunakan alur koreksi/adjustment, bukan proses ulang.';
  end if;

  select coalesce(max(run_number),0)+1 into v_run_number
  from public.payroll_runs where payroll_period_id=p_payroll_period_id;

  insert into public.payroll_runs(payroll_period_id,run_number,status,processed_by,processed_at)
  values(p_payroll_period_id,v_run_number,'DRAFT',v_user,now())
  returning id into v_run_id;

  insert into public.payroll_run_approvals(payroll_run_id,action,actor_id,actor_role,before_status,after_status)
  values(v_run_id,'PROCESSED',v_user,v_role,v_period.status,'DRAFT');

  update public.payroll_periods set status='PROCESSING' where id=p_payroll_period_id;
  return v_run_id;
end;
$$;

create or replace function public.submit_payroll_run_for_review(p_run_id uuid,p_source_snapshot jsonb,p_snapshot_hash text)
returns void
language plpgsql
security definer
set search_path=public
as $$
declare
  v_user uuid := auth.uid();
  v_role text := public.current_app_role();
  v_run public.payroll_runs%rowtype;
  v_period public.payroll_periods%rowtype;
  v_details integer;
  v_pending integer;
begin
  if v_user is null or v_role not in ('SUPER_ADMIN','HRD') then raise exception 'Akses ditolak.'; end if;
  select * into v_run from public.payroll_runs where id=p_run_id for update;
  if not found then raise exception 'Payroll run tidak ditemukan.'; end if;
  if v_run.status not in ('DRAFT','CALCULATED') then raise exception 'Payroll run tidak dapat diajukan untuk review dari status %.',v_run.status; end if;
  select * into v_period from public.payroll_periods where id=v_run.payroll_period_id for update;
  if v_period.status not in ('PROCESSING','REVIEWED') then raise exception 'Status periode tidak sesuai untuk review.'; end if;
  select count(*) into v_details from public.payroll_details where payroll_run_id=p_run_id;
  if v_details=0 then raise exception 'Payroll belum memiliki rincian karyawan.'; end if;
  select count(*) into v_pending
  from public.payroll_details
  where payroll_run_id=p_run_id and (total_earnings<0 or total_deductions<0 or net_pay<0 or calculation_snapshot->>'ready' is distinct from 'true');
  if v_pending>0 then raise exception 'Terdapat rincian payroll belum lengkap atau bernilai negatif.'; end if;

  update public.payroll_runs
  set status='REVIEWED',reviewed_by=v_user,reviewed_at=now(),
      source_snapshot=coalesce(p_source_snapshot,'{}'::jsonb),
      snapshot_hash=p_snapshot_hash,
      total_employees=v_details,
      total_earnings=(select coalesce(sum(total_earnings),0) from public.payroll_details where payroll_run_id=p_run_id),
      total_deductions=(select coalesce(sum(total_deductions),0) from public.payroll_details where payroll_run_id=p_run_id),
      total_net_pay=(select coalesce(sum(net_pay),0) from public.payroll_details where payroll_run_id=p_run_id)
  where id=p_run_id;
  update public.payroll_periods set status='REVIEWED' where id=v_period.id;
  insert into public.payroll_run_approvals(payroll_run_id,action,actor_id,actor_role,before_status,after_status)
  values(p_run_id,'SUBMITTED_FOR_REVIEW',v_user,v_role,v_run.status,'REVIEWED');
end;
$$;

create or replace function public.approve_payroll_run(p_run_id uuid,p_note text default null)
returns void
language plpgsql
security definer
set search_path=public
as $$
declare
  v_user uuid := auth.uid();
  v_role text := public.current_app_role();
  v_run public.payroll_runs%rowtype;
  v_period public.payroll_periods%rowtype;
begin
  if v_user is null or v_role<>'SUPER_ADMIN' then raise exception 'Persetujuan akhir hanya dapat dilakukan Super Admin.'; end if;
  select * into v_run from public.payroll_runs where id=p_run_id for update;
  if not found or v_run.status<>'REVIEWED' then raise exception 'Payroll harus berstatus REVIEWED sebelum disetujui.'; end if;
  if v_run.reviewed_by=v_user then raise exception 'Pemeriksa dan pemberi persetujuan akhir harus berbeda akun.'; end if;
  select * into v_period from public.payroll_periods where id=v_run.payroll_period_id for update;
  update public.payroll_runs set status='APPROVED',approved_by=v_user,approved_at=now() where id=p_run_id;
  update public.payroll_periods set status='APPROVED' where id=v_period.id;
  insert into public.payroll_run_approvals(payroll_run_id,action,actor_id,actor_role,note,before_status,after_status)
  values(p_run_id,'APPROVED',v_user,v_role,p_note,v_run.status,'APPROVED');
end;
$$;

create or replace function public.reject_payroll_run(p_run_id uuid,p_reason text)
returns void
language plpgsql
security definer
set search_path=public
as $$
declare
  v_user uuid := auth.uid();
  v_role text := public.current_app_role();
  v_run public.payroll_runs%rowtype;
  v_period public.payroll_periods%rowtype;
begin
  if v_user is null or v_role<>'SUPER_ADMIN' then raise exception 'Penolakan approval akhir hanya dapat dilakukan Super Admin.'; end if;
  if length(btrim(coalesce(p_reason,'')))<5 then raise exception 'Alasan penolakan minimal 5 karakter.'; end if;
  select * into v_run from public.payroll_runs where id=p_run_id for update;
  if not found or v_run.status<>'REVIEWED' then raise exception 'Hanya payroll REVIEWED yang dapat ditolak.'; end if;
  select * into v_period from public.payroll_periods where id=v_run.payroll_period_id for update;
  update public.payroll_runs set status='DRAFT',rejected_by=v_user,rejected_at=now(),rejection_note=p_reason where id=p_run_id;
  update public.payroll_periods set status='PROCESSING' where id=v_period.id;
  insert into public.payroll_run_approvals(payroll_run_id,action,actor_id,actor_role,note,before_status,after_status)
  values(p_run_id,'REJECTED',v_user,v_role,p_reason,v_run.status,'DRAFT');
end;
$$;

create or replace function public.mark_payroll_run_paid(p_run_id uuid,p_payment_reference text)
returns void
language plpgsql
security definer
set search_path=public
as $$
declare
  v_user uuid := auth.uid();
  v_role text := public.current_app_role();
  v_run public.payroll_runs%rowtype;
  v_period public.payroll_periods%rowtype;
begin
  if v_user is null or v_role<>'SUPER_ADMIN' then raise exception 'Pencatatan pembayaran hanya dapat dilakukan Super Admin.'; end if;
  if length(btrim(coalesce(p_payment_reference,'')))<3 then raise exception 'Referensi pembayaran wajib diisi.'; end if;
  select * into v_run from public.payroll_runs where id=p_run_id for update;
  if not found or v_run.status<>'APPROVED' then raise exception 'Payroll harus disetujui sebelum dicatat dibayar.'; end if;
  select * into v_period from public.payroll_periods where id=v_run.payroll_period_id for update;
  update public.payroll_runs set status='PAID' where id=p_run_id;
  update public.payroll_periods set status='PAID' where id=v_period.id;
  insert into public.payroll_run_approvals(payroll_run_id,action,actor_id,actor_role,note,before_status,after_status)
  values(p_run_id,'PAID',v_user,v_role,p_payment_reference,v_run.status,'PAID');
end;
$$;

create or replace function public.close_payroll_run(p_run_id uuid,p_note text default null)
returns void
language plpgsql
security definer
set search_path=public
as $$
declare
  v_user uuid := auth.uid();
  v_role text := public.current_app_role();
  v_run public.payroll_runs%rowtype;
  v_period public.payroll_periods%rowtype;
begin
  if v_user is null or v_role<>'SUPER_ADMIN' then raise exception 'Penutupan payroll hanya dapat dilakukan Super Admin.'; end if;
  select * into v_run from public.payroll_runs where id=p_run_id for update;
  if not found or v_run.status<>'PAID' then raise exception 'Payroll harus tercatat PAID sebelum ditutup.'; end if;
  select * into v_period from public.payroll_periods where id=v_run.payroll_period_id for update;
  update public.payroll_runs set status='CLOSED' where id=p_run_id;
  update public.payroll_periods set status='CLOSED' where id=v_period.id;
  insert into public.payroll_run_approvals(payroll_run_id,action,actor_id,actor_role,note,before_status,after_status)
  values(p_run_id,'CLOSED',v_user,v_role,p_note,v_run.status,'CLOSED');
end;
$$;

revoke all on function public.process_payroll_run(uuid) from public;
revoke all on function public.submit_payroll_run_for_review(uuid,jsonb,text) from public;
revoke all on function public.approve_payroll_run(uuid,text) from public;
revoke all on function public.reject_payroll_run(uuid,text) from public;
revoke all on function public.mark_payroll_run_paid(uuid,text) from public;
revoke all on function public.close_payroll_run(uuid,text) from public;
grant execute on function public.process_payroll_run(uuid) to authenticated;
grant execute on function public.submit_payroll_run_for_review(uuid,jsonb,text) to authenticated;
grant execute on function public.approve_payroll_run(uuid,text) to authenticated;
grant execute on function public.reject_payroll_run(uuid,text) to authenticated;
grant execute on function public.mark_payroll_run_paid(uuid,text) to authenticated;
grant execute on function public.close_payroll_run(uuid,text) to authenticated;
