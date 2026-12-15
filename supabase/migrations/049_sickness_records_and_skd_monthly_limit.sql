-- HRM PT APP: categorized sickness / medical leave records.

-- Private Storage bucket and HR-only object policies for medical evidence.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('sickness-documents','sickness-documents',false,10485760,array['application/pdf','image/png','image/jpeg'])
on conflict (id) do update set
  public=false,
  file_size_limit=10485760,
  allowed_mime_types=array['application/pdf','image/png','image/jpeg'];

drop policy if exists "sickness_documents_hr_read" on storage.objects;
create policy "sickness_documents_hr_read" on storage.objects
for select to authenticated
using (bucket_id='sickness-documents' and public.is_hr_admin());
drop policy if exists "sickness_documents_hr_insert" on storage.objects;
create policy "sickness_documents_hr_insert" on storage.objects
for insert to authenticated
with check (bucket_id='sickness-documents' and public.is_hr_admin());
drop policy if exists "sickness_documents_hr_update" on storage.objects;
create policy "sickness_documents_hr_update" on storage.objects
for update to authenticated
using (bucket_id='sickness-documents' and public.is_hr_admin())
with check (bucket_id='sickness-documents' and public.is_hr_admin());
drop policy if exists "sickness_documents_hr_delete" on storage.objects;
create policy "sickness_documents_hr_delete" on storage.objects
for delete to authenticated
using (bucket_id='sickness-documents' and public.is_hr_admin());

-- SKD payment policy: at most one paid sickness day per calendar month.
-- Work accident cases remain separate and are flagged for HRD review;
-- this migration does not invent an accident-benefit amount or legal entitlement.

create table if not exists public.sickness_records (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id),
  sick_date date not null,
  sick_category text not null check (sick_category in ('SKD','WORK_ACCIDENT')),
  days numeric(5,2) not null default 1 check (days > 0 and days <= 31),
  diagnosis_note text,
  incident_note text,
  document_path text,
  payment_status text not null default 'PENDING'
    check (payment_status in ('PENDING','PAID','UNPAID','REVIEW_REQUIRED')),
  is_approved boolean not null default false,
  approved_by uuid references public.user_profiles(id),
  approved_at timestamptz,
  paid_in_month date,
  linked_attendance_id uuid references public.attendance_records(id),
  created_by uuid references public.user_profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(employee_id, sick_date, sick_category)
);

create index if not exists idx_sickness_employee_date
  on public.sickness_records(employee_id, sick_date);
create index if not exists idx_sickness_category_paid_month
  on public.sickness_records(employee_id, sick_category, paid_in_month);

alter table public.sickness_records enable row level security;
grant select, insert, update, delete on public.sickness_records to authenticated;

drop policy if exists "sickness_records_hr_only" on public.sickness_records;
create policy "sickness_records_hr_only"
on public.sickness_records for all to authenticated
using (public.is_hr_admin())
with check (public.is_hr_admin());

-- Reserve a maximum of one paid SKD day per employee per calendar month.
-- HRD must approve a record before setting payment_status = PAID.
create or replace function public.enforce_skd_monthly_paid_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  month_start date;
  paid_exists boolean;
begin
  if new.sick_category <> 'SKD' then
    return new;
  end if;

  month_start := date_trunc('month', new.sick_date)::date;
  if new.payment_status = 'PAID' then
    if not new.is_approved then
      raise exception 'Catatan sakit SKD harus disetujui HRD sebelum dibayar.';
    end if;
    if new.days > 1 then
      raise exception 'SKD yang dibayarkan maksimal 1 hari dalam satu catatan.';
    end if;

    perform pg_advisory_xact_lock(hashtext(new.employee_id::text), hashtext(month_start::text));

    select exists (
      select 1 from public.sickness_records s
      where s.employee_id = new.employee_id
        and s.sick_category = 'SKD'
        and s.payment_status = 'PAID'
        and s.paid_in_month = month_start
        and s.id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid)
    ) into paid_exists;

    if paid_exists then
      raise exception 'Jatah sakit dengan SKD berbayar 1 kali dalam bulan ini sudah digunakan.';
    end if;
    new.paid_in_month := month_start;
  elsif new.payment_status <> 'PAID' then
    new.paid_in_month := null;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_enforce_skd_monthly_paid_limit on public.sickness_records;
create trigger trg_enforce_skd_monthly_paid_limit
before insert or update of employee_id, sick_date, sick_category, days, payment_status, is_approved
on public.sickness_records
for each row execute function public.enforce_skd_monthly_paid_limit();

-- Add a distinct attendance status for work-related accidents, retaining SICK.
alter table public.attendance_records
  drop constraint if exists attendance_records_status_check;
alter table public.attendance_records
  add constraint attendance_records_status_check
  check (status in ('PENDING','PRESENT','LATE','ABSENT','SICK','WORK_ACCIDENT','LEAVE','PERMISSION','MISSING_IN','MISSING_OUT','HOLIDAY'));

comment on table public.sickness_records is
'HRD sickness registry. SKD payment is capped at one paid day per employee per calendar month. Work accidents require separate review.';

grant usage on schema public to authenticated;
grant select, insert, update, delete on table public.sickness_records to authenticated;
notify pgrst, 'reload schema';
