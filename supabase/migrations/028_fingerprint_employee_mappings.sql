-- Stage 1: managed mapping between Solution fingerprint IDs and HRM employees.
-- Never assume a device ID is an NPK. HRD must explicitly map each device user ID.
create extension if not exists btree_gist;

create table if not exists public.fingerprint_employee_mappings (
  id uuid primary key default gen_random_uuid(),
  source_device text not null default 'SOLUTION',
  device_user_id text not null,
  employee_id uuid not null references public.employees(id) on delete restrict,
  effective_from date not null default current_date,
  effective_to date,
  is_active boolean not null default true,
  notes text,
  created_by uuid references public.user_profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (length(trim(device_user_id)) > 0),
  check (effective_to is null or effective_to >= effective_from)
);

-- Prevent overlapping effective periods for the same device ID at database level.
-- Inclusive date ranges are represented as [effective_from, effective_to + 1 day).
do $
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'fingerprint_mapping_no_overlapping_device_periods'
      and conrelid = 'public.fingerprint_employee_mappings'::regclass
  ) then
    alter table public.fingerprint_employee_mappings
      add constraint fingerprint_mapping_no_overlapping_device_periods
      exclude using gist (
        source_device with =,
        device_user_id with =,
        daterange(effective_from, effective_to + 1, '[)') with &&
      )
      deferrable initially immediate;
  end if;
end $;

create index if not exists idx_fingerprint_mapping_employee
  on public.fingerprint_employee_mappings(employee_id, effective_from desc);

create index if not exists idx_fingerprint_mapping_device_period
  on public.fingerprint_employee_mappings(source_device, device_user_id, effective_from, effective_to);

alter table public.fingerprint_employee_mappings enable row level security;
grant select, insert, update, delete on public.fingerprint_employee_mappings to authenticated;

drop policy if exists fingerprint_mapping_hr_select on public.fingerprint_employee_mappings;
create policy fingerprint_mapping_hr_select
on public.fingerprint_employee_mappings for select to authenticated
using (public.is_hr_admin());

drop policy if exists fingerprint_mapping_hr_manage on public.fingerprint_employee_mappings;
create policy fingerprint_mapping_hr_manage
on public.fingerprint_employee_mappings for all to authenticated
using (public.is_hr_admin()) with check (public.is_hr_admin());

comment on table public.fingerprint_employee_mappings is
'Explicit mapping from fingerprint device user ID to HRM employee. Device IDs must not be assumed to equal NPK.';
