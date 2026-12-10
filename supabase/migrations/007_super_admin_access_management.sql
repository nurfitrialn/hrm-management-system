-- Access management is exclusive to SUPER_ADMIN.
-- HRD retains operational HRM access but may only read its own user profile.

create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_app_role() = 'SUPER_ADMIN', false)
$$;

revoke all on function public.is_super_admin() from public;
grant execute on function public.is_super_admin() to authenticated;

grant select, update on public.user_profiles to authenticated;

drop policy if exists "profile_select_self_or_hr" on public.user_profiles;
create policy "profile_select_self_or_super_admin" on public.user_profiles
for select to authenticated
using (id = auth.uid() or public.is_super_admin());

drop policy if exists "profile_update_super_admin_only" on public.user_profiles;
create policy "profile_update_super_admin_only" on public.user_profiles
for update to authenticated
using (public.is_super_admin())
with check (public.is_super_admin());

-- Do not allow HRD to read the full account directory; its own profile remains readable.
