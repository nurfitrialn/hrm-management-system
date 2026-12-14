-- Allow SUPER_ADMIN to update only the account-to-employee relationship.
-- Existing policy 007 grants broad UPDATE on user_profiles; revoke it and
-- restore column-level UPDATE grants so roles/status remain controlled.
revoke update on public.user_profiles from authenticated;
grant update (employee_id, avatar_path) on public.user_profiles to authenticated;

drop policy if exists "profile_update_super_admin_only" on public.user_profiles;
create policy "profile_update_super_admin_only"
on public.user_profiles for update to authenticated
using (public.is_super_admin())
with check (public.is_super_admin());

-- The employees table already enforces a unique employee_id per user_profiles row.
-- This FK/index model ensures one employee record cannot be linked to two accounts.
