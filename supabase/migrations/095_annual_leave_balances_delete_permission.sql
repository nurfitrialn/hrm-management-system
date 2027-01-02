-- Migration 095: allow HR users to delete annual leave balance rows.
-- Row-level security remains the authorization boundary: the existing
-- leave_balances_manage_hr policy restricts all writes, including DELETE,
-- to public.is_hr_admin(). This does not alter or delete any existing data.
grant delete on table public.leave_balances to authenticated;
