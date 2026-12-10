-- Allow signed-in users to read their own HRM profile.
-- Row-level security from migration 002 continues to restrict which rows are visible.
-- Do not grant INSERT/UPDATE/DELETE here: roles and profile identity are provisioned by administrators.

grant select on public.user_profiles to authenticated;

drop policy if exists "profile_select_self_or_hr" on public.user_profiles;
create policy "profile_select_self_or_hr" on public.user_profiles
for select to authenticated
using (
  id = auth.uid()
  or public.is_hr_admin()
);
