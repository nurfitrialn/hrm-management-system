-- Payroll Processing + Approval workflow (Stages 7 and 8).
-- All payroll snapshots are written in one database transaction.
-- Approved/paid/closed runs are immutable; corrections use adjustment runs.

alter table public.payroll_runs
  add column if not exists run_type text not null default 'NORMAL',
  add column if not exists adjustment_of_run_id uuid references public.payroll_runs(id) on delete restrict,
  add column if not exists adjustment_reason text,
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
  add column if not exists total_net_pay numeric(16,2) not null default 0,
  add column if not exists payment_reference text,
  add column if not exists payment_recorded_by uuid references auth.users(id) on delete set null,
  add column if not exists payment_recorded_at timestamptz;

alter table public.payroll_runs
  drop constraint if exists payroll_runs_run_type_check,
  add constraint payroll_runs_run_type_check
    check (run_type in ('NORMAL','ADJUSTMENT')),
  drop constraint if exists payroll_runs_adjustment_source_check,
  add constraint payroll_runs_adjustment_source_check
    check ((run_type='NORMAL' and adjustment_of_run_id is null and adjustment_reason is null)
        or (run_type='ADJUSTMENT' and adjustment_of_run_id is not null and length(btrim(coalesce(adjustment_reason,'')))>=5));

alter table public.payroll_runs
  drop constraint if exists payroll_runs_status_check,
  add constraint payroll_runs_status_check
    check (status in ('DRAFT','CALCULATED','REVIEWED','APPROVED','PAID','CLOSED','REJECTED'));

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
  action text not null check (action in ('PROCESSED','REVIEWED','REJECTED','APPROVED','PAID','CLOSED','ADJUSTMENT_CREATED')),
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
  adjustment_payroll_run_id uuid not null unique references public.payroll_runs(id) on delete restrict,
  reason text not null check(length(btrim(reason))>=5),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique(source_payroll_run_id,adjustment_payroll_run_id)
);

create unique index if not exists payroll_one_active_normal_run_per_period_idx
  on public.payroll_runs(payroll_period_id)
  where run_type='NORMAL' and status in ('DRAFT','CALCULATED','REVIEWED','APPROVED','PAID','CLOSED');
create unique index if not exists payroll_one_active_adjustment_per_source_idx
  on public.payroll_runs(adjustment_of_run_id)
  where run_type='ADJUSTMENT' and status in ('DRAFT','CALCULATED','REVIEWED','APPROVED','PAID','CLOSED');

alter table public.payroll_run_approvals enable row level security;
alter table public.payroll_adjustments enable row level security;

drop policy if exists payroll_run_approvals_read_staff on public.payroll_run_approvals;
create policy payroll_run_approvals_read_staff on public.payroll_run_approvals
  for select to authenticated using (public.is_payroll_staff());
drop policy if exists payroll_adjustments_read_staff on public.payroll_adjustments;
create policy payroll_adjustments_read_staff on public.payroll_adjustments
  for select to authenticated using (public.is_payroll_staff());

grant select on public.payroll_run_approvals,public.payroll_adjustments to authenticated;
grant select on public.payroll_runs,public.payroll_details,public.payroll_line_items to authenticated;

-- Only the security-definer RPC below can mutate payroll snapshots/status.
revoke insert,update,delete on public.payroll_runs from authenticated;
revoke insert,update,delete on public.payroll_details from authenticated;
revoke insert,update,delete on public.payroll_line_items from authenticated;
revoke insert,update,delete on public.payroll_run_approvals from authenticated;
revoke insert,update,delete on public.payroll_adjustments from authenticated;

create or replace function public.process_payroll_run(
  p_payroll_period_id uuid,
  p_details jsonb,
  p_source_snapshot jsonb,
  p_snapshot_hash text,
  p_run_type text default 'NORMAL',
  p_adjustment_of_run_id uuid default null,
  p_adjustment_reason text default null
)
returns uuid
language plpgsql
security definer
set search_path=public
as $$
declare
  v_user uuid := auth.uid();
  v_role text := public.current_app_role();
  v_period public.payroll_periods%rowtype;
  v_source public.payroll_runs%rowtype;
  v_run_id uuid;
  v_run_number integer;
  v_row jsonb;
  v_item jsonb;
  v_detail_id uuid;
  v_count integer := 0;
  v_total_earnings numeric(16,2) := 0;
  v_total_deductions numeric(16,2) := 0;
  v_total_net numeric(16,2) := 0;
begin
  if v_user is null or v_role not in ('SUPER_ADMIN','HRD') then
    raise exception 'Hanya HRD atau Super Admin yang dapat memproses payroll.';
  end if;
  if jsonb_typeof(p_details)<>'array' or jsonb_array_length(p_details)=0 then
    raise exception 'Snapshot payroll harus berisi rincian karyawan.';
  end if;
  if length(coalesce(p_snapshot_hash,''))<32 then raise exception 'Hash snapshot tidak valid.'; end if;
  if p_run_type not in ('NORMAL','ADJUSTMENT') then raise exception 'Jenis payroll run tidak valid.'; end if;

  select * into v_period from public.payroll_periods where id=p_payroll_period_id for update;
  if not found then raise exception 'Periode payroll tidak ditemukan.'; end if;

  if p_run_type='NORMAL' then
    if p_adjustment_of_run_id is not null or p_adjustment_reason is not null then raise exception 'Referensi adjustment tidak boleh disertakan pada run normal.'; end if;
    if v_period.status not in ('OPEN','PROCESSING') then raise exception 'Periode tidak dapat diproses dari status %.',v_period.status; end if;
    if exists(select 1 from public.payroll_runs where payroll_period_id=p_payroll_period_id and run_type='NORMAL' and status in ('DRAFT','CALCULATED','REVIEWED','APPROVED','PAID','CLOSED')) then
      raise exception 'Periode ini sudah memiliki payroll run normal aktif.';
    end if;
  else
    if p_adjustment_of_run_id is null or length(btrim(coalesce(p_adjustment_reason,'')))<5 then raise exception 'Adjustment wajib merujuk payroll final dan memiliki alasan.'; end if;
    select * into v_source from public.payroll_runs where id=p_adjustment_of_run_id for update;
    if not found or v_source.payroll_period_id<>p_payroll_period_id or v_source.status not in ('APPROVED','PAID','CLOSED') then
      raise exception 'Adjustment hanya dapat dibuat untuk payroll periode yang sama dan sudah disetujui/dibayar/ditutup.';
    end if;
    if exists(select 1 from public.payroll_runs where adjustment_of_run_id=p_adjustment_of_run_id and run_type='ADJUSTMENT' and status in ('DRAFT','CALCULATED','REVIEWED','APPROVED','PAID','CLOSED')) then
      raise exception 'Payroll ini sudah memiliki adjustment aktif.';
    end if;
  end if;

  select coalesce(max(run_number),0)+1 into v_run_number
  from public.payroll_runs where payroll_period_id=p_payroll_period_id;

  insert into public.payroll_runs(
    payroll_period_id,run_number,status,processed_by,processed_at,run_type,
    adjustment_of_run_id,adjustment_reason,source_snapshot,snapshot_hash
  ) values (
    p_payroll_period_id,v_run_number,'DRAFT',v_user,now(),p_run_type,
    p_adjustment_of_run_id,p_adjustment_reason,coalesce(p_source_snapshot,'{}'::jsonb),p_snapshot_hash
  ) returning id into v_run_id;

  for v_row in select value from jsonb_array_elements(p_details) loop
    if coalesce((v_row->>'ready')::boolean,false) is not true then raise exception 'Ada rincian karyawan yang belum siap diproses.'; end if;
    if p_run_type='NORMAL' and ((v_row->>'total_earnings')::numeric<0 or (v_row->>'total_deductions')::numeric<0 or (v_row->>'net_pay')::numeric<0) then raise exception 'Nilai bruto, potongan, dan netto payroll normal tidak boleh negatif.'; end if;
    insert into public.payroll_details(
      payroll_run_id,employee_id,employee_name_snapshot,employee_npk_snapshot,
      department_snapshot,position_snapshot,pay_type_snapshot,daily_rate_snapshot,
      monthly_salary_snapshot,payable_days,approved_paid_leave_days,sick_paid_days,
      overtime_amount,total_earnings,total_deductions,net_pay,gross_pay,calculation_snapshot
    ) values (
      v_run_id,(v_row->>'employee_id')::uuid,v_row->>'employee_name',v_row->>'employee_npk',
      v_row->>'department',v_row->>'position',(v_row->>'pay_type')::text,
      nullif(v_row->>'daily_rate','')::numeric,nullif(v_row->>'monthly_salary','')::numeric,
      coalesce(nullif(v_row->>'payable_days','')::numeric,0),
      coalesce(nullif(v_row->>'paid_leave_days','')::numeric,0),
      coalesce(nullif(v_row->>'sick_paid_days','')::numeric,0),
      coalesce(nullif(v_row->>'overtime_amount','')::numeric,0),
      (v_row->>'total_earnings')::numeric,(v_row->>'total_deductions')::numeric,
      (v_row->>'net_pay')::numeric,(v_row->>'total_earnings')::numeric,
      coalesce(v_row->'calculation_snapshot','{}'::jsonb)
    ) returning id into v_detail_id;
    v_count:=v_count+1;
    v_total_earnings:=v_total_earnings+(v_row->>'total_earnings')::numeric;
    v_total_deductions:=v_total_deductions+(v_row->>'total_deductions')::numeric;
    v_total_net:=v_total_net+(v_row->>'net_pay')::numeric;

    for v_item in select value from jsonb_array_elements(coalesce(v_row->'items','[]'::jsonb)) loop
      insert into public.payroll_line_items(
        payroll_detail_id,salary_component_id,description,item_type,amount,
        source_reference,quantity,rate,source_record_id,calculation_snapshot
      ) values (
        v_detail_id,nullif(v_item->>'salary_component_id','')::uuid,
        coalesce(v_item->>'description','Komponen payroll'),
        (v_item->>'item_type')::text,(v_item->>'amount')::numeric,
        v_item->>'source_reference',nullif(v_item->>'quantity','')::numeric,
        nullif(v_item->>'rate','')::numeric,nullif(v_item->>'source_record_id','')::uuid,
        coalesce(v_item->'calculation_snapshot','{}'::jsonb)
      );
    end loop;
  end loop;

  if v_count=0 then raise exception 'Tidak ada rincian karyawan yang tersimpan.'; end if;
  update public.payroll_runs set
    status='CALCULATED',total_employees=v_count,
    total_earnings=v_total_earnings,total_deductions=v_total_deductions,total_net_pay=v_total_net
  where id=v_run_id;

  if p_run_type='NORMAL' then update public.payroll_periods set status='PROCESSING' where id=p_payroll_period_id; end if;

  insert into public.payroll_run_approvals(payroll_run_id,action,actor_id,actor_role,note,before_status,after_status)
  values(v_run_id,'PROCESSED',v_user,v_role,case when p_run_type='ADJUSTMENT' then p_adjustment_reason else null end,'OPEN','CALCULATED');
  if p_run_type='ADJUSTMENT' then
    insert into public.payroll_adjustments(source_payroll_run_id,adjustment_payroll_run_id,reason,created_by)
    values(p_adjustment_of_run_id,v_run_id,p_adjustment_reason,v_user);
  end if;
  return v_run_id;
end;
$$;

create or replace function public.review_payroll_run(p_run_id uuid,p_note text)
returns void
language plpgsql
security definer
set search_path=public
as $$
declare
  v_user uuid := auth.uid();
  v_role text := public.current_app_role();
  v_run public.payroll_runs%rowtype;
begin
  if v_user is null or v_role<>'HRD' then raise exception 'Pemeriksaan payroll hanya dapat dilakukan HRD.'; end if;
  if length(btrim(coalesce(p_note,'')))<5 then raise exception 'Catatan pemeriksaan HRD minimal 5 karakter.'; end if;
  select * into v_run from public.payroll_runs where id=p_run_id for update;
  if not found or v_run.status<>'CALCULATED' then raise exception 'Payroll harus berstatus CALCULATED sebelum diperiksa.'; end if;
  update public.payroll_runs set status='REVIEWED',reviewed_by=v_user,reviewed_at=now(),review_note=p_note where id=p_run_id;
  if v_run.run_type='NORMAL' then update public.payroll_periods set status='REVIEWED' where id=v_run.payroll_period_id; end if;
  insert into public.payroll_run_approvals(payroll_run_id,action,actor_id,actor_role,note,before_status,after_status)
  values(p_run_id,'REVIEWED',v_user,v_role,p_note,v_run.status,'REVIEWED');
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
begin
  if v_user is null or v_role<>'SUPER_ADMIN' then raise exception 'Persetujuan akhir hanya dapat dilakukan Super Admin.'; end if;
  select * into v_run from public.payroll_runs where id=p_run_id for update;
  if not found or v_run.status<>'REVIEWED' then raise exception 'Payroll harus berstatus REVIEWED sebelum disetujui.'; end if;
  if v_run.reviewed_by=v_user then raise exception 'Pemeriksa HRD dan pemberi persetujuan akhir harus berbeda akun.'; end if;
  update public.payroll_runs set status='APPROVED',approved_by=v_user,approved_at=now() where id=p_run_id;
  if v_run.run_type='NORMAL' then update public.payroll_periods set status='APPROVED' where id=v_run.payroll_period_id; end if;
  insert into public.payroll_run_approvals(payroll_run_id,action,actor_id,actor_role,note,before_status,after_status)
  values(p_run_id,'APPROVED',v_user,v_role,p_note,'REVIEWED','APPROVED');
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
begin
  if v_user is null or v_role<>'SUPER_ADMIN' then raise exception 'Penolakan approval akhir hanya dapat dilakukan Super Admin.'; end if;
  if length(btrim(coalesce(p_reason,'')))<5 then raise exception 'Alasan penolakan minimal 5 karakter.'; end if;
  select * into v_run from public.payroll_runs where id=p_run_id for update;
  if not found or v_run.status<>'REVIEWED' then raise exception 'Hanya payroll REVIEWED yang dapat ditolak.'; end if;
  update public.payroll_runs set status='REJECTED',rejected_by=v_user,rejected_at=now(),rejection_note=p_reason where id=p_run_id;
  if v_run.run_type='NORMAL' then update public.payroll_periods set status='PROCESSING' where id=v_run.payroll_period_id; end if;
  insert into public.payroll_run_approvals(payroll_run_id,action,actor_id,actor_role,note,before_status,after_status)
  values(p_run_id,'REJECTED',v_user,v_role,p_reason,'REVIEWED','REJECTED');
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
begin
  if v_user is null or v_role<>'SUPER_ADMIN' then raise exception 'Pencatatan pembayaran hanya dapat dilakukan Super Admin.'; end if;
  if length(btrim(coalesce(p_payment_reference,'')))<3 then raise exception 'Referensi pembayaran wajib diisi.'; end if;
  select * into v_run from public.payroll_runs where id=p_run_id for update;
  if not found or v_run.status<>'APPROVED' then raise exception 'Payroll harus disetujui sebelum dicatat dibayar.'; end if;
  update public.payroll_runs set status='PAID',payment_reference=p_payment_reference,payment_recorded_by=v_user,payment_recorded_at=now() where id=p_run_id;
  if v_run.run_type='NORMAL' then update public.payroll_periods set status='PAID' where id=v_run.payroll_period_id; end if;
  insert into public.payroll_run_approvals(payroll_run_id,action,actor_id,actor_role,note,before_status,after_status)
  values(p_run_id,'PAID',v_user,v_role,p_payment_reference,'APPROVED','PAID');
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
begin
  if v_user is null or v_role<>'SUPER_ADMIN' then raise exception 'Penutupan payroll hanya dapat dilakukan Super Admin.'; end if;
  select * into v_run from public.payroll_runs where id=p_run_id for update;
  if not found or v_run.status<>'PAID' then raise exception 'Payroll harus tercatat PAID sebelum ditutup.'; end if;
  update public.payroll_runs set status='CLOSED' where id=p_run_id;
  if v_run.run_type='NORMAL' then update public.payroll_periods set status='CLOSED' where id=v_run.payroll_period_id; end if;
  insert into public.payroll_run_approvals(payroll_run_id,action,actor_id,actor_role,note,before_status,after_status)
  values(p_run_id,'CLOSED',v_user,v_role,p_note,'PAID','CLOSED');
end;
$$;

create or replace function public.guard_payroll_snapshot_mutation()
returns trigger
language plpgsql
as $$
declare
  v_run_id uuid;
  v_status text;
begin
  if tg_table_name='payroll_details' then
    v_run_id:=case when tg_op='DELETE' then old.payroll_run_id else new.payroll_run_id end;
  else
    select payroll_run_id into v_run_id
    from public.payroll_details
    where id=case when tg_op='DELETE' then old.payroll_detail_id else new.payroll_detail_id end;
  end if;
  select status into v_status from public.payroll_runs where id=v_run_id for update;
  if v_status is null or v_status not in ('DRAFT','CALCULATED') then
    raise exception 'Snapshot payroll hanya boleh diubah sebelum pemeriksaan HRD. Gunakan adjustment setelah payroll final.';
  end if;
  return case when tg_op='DELETE' then old else new end;
end;
$$;
drop trigger if exists guard_payroll_details_mutation on public.payroll_details;
create trigger guard_payroll_details_mutation before insert or update or delete on public.payroll_details
for each row execute function public.guard_payroll_snapshot_mutation();
drop trigger if exists guard_payroll_line_items_mutation on public.payroll_line_items;
create trigger guard_payroll_line_items_mutation before insert or update or delete on public.payroll_line_items
for each row execute function public.guard_payroll_snapshot_mutation();

create or replace function public.prevent_payroll_approval_log_mutation()
returns trigger
language plpgsql
as $$ begin raise exception 'Riwayat persetujuan payroll bersifat permanen dan tidak dapat diubah/dihapus.'; end $$;
drop trigger if exists payroll_approval_log_immutable on public.payroll_run_approvals;
create trigger payroll_approval_log_immutable before update or delete on public.payroll_run_approvals
for each row execute function public.prevent_payroll_approval_log_mutation();

revoke all on function public.process_payroll_run(uuid,jsonb,jsonb,text,text,uuid,text) from public;
revoke all on function public.review_payroll_run(uuid,text) from public;
revoke all on function public.approve_payroll_run(uuid,text) from public;
revoke all on function public.reject_payroll_run(uuid,text) from public;
revoke all on function public.mark_payroll_run_paid(uuid,text) from public;
revoke all on function public.close_payroll_run(uuid,text) from public;
grant execute on function public.process_payroll_run(uuid,jsonb,jsonb,text,text,uuid,text) to authenticated;
grant execute on function public.review_payroll_run(uuid,text) to authenticated;
grant execute on function public.approve_payroll_run(uuid,text) to authenticated;
grant execute on function public.reject_payroll_run(uuid,text) to authenticated;
grant execute on function public.mark_payroll_run_paid(uuid,text) to authenticated;
grant execute on function public.close_payroll_run(uuid,text) to authenticated;
