-- Central company configuration shared by all authenticated HRM users.
-- Only SUPER_ADMIN can create or change company settings; HRD is read-only.
create table if not exists public.company_settings (
  id text primary key check (id = 'default'),
  settings jsonb not null default '{}'::jsonb,
  updated_by uuid references public.user_profiles(id),
  updated_at timestamptz not null default now()
);

alter table public.company_settings enable row level security;
grant select, insert, update on public.company_settings to authenticated;

drop policy if exists "company_settings_read_authenticated" on public.company_settings;
create policy "company_settings_read_authenticated" on public.company_settings
for select to authenticated
using (public.current_app_role() in ('SUPER_ADMIN','HRD'));

drop policy if exists "company_settings_insert_super_admin" on public.company_settings;
create policy "company_settings_insert_super_admin" on public.company_settings
for insert to authenticated
with check (public.is_super_admin() and updated_by = auth.uid());

drop policy if exists "company_settings_update_super_admin" on public.company_settings;
create policy "company_settings_update_super_admin" on public.company_settings
for update to authenticated
using (public.is_super_admin())
with check (public.is_super_admin() and updated_by = auth.uid());

create or replace function public.set_company_settings_updated_at()
returns trigger language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists company_settings_updated_at on public.company_settings;
create trigger company_settings_updated_at
before update on public.company_settings
for each row execute function public.set_company_settings_updated_at();
