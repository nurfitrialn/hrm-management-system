-- Migration 094: grant the authenticated HRM client the SQL privileges
-- required by annual leave entitlement management.
--
-- Existing RLS policies remain the authorization boundary:
--   leave_balances_read_scoped: own rows or HR admins may SELECT.
--   leave_balances_manage_hr: HR admins may INSERT/UPDATE/DELETE rows.
--   audit_logs_insert_authenticated: actor_id must equal auth.uid().
--
-- This migration changes permissions only. It does not modify or backfill data.

grant usage on schema public to authenticated;

-- The annual leave entitlement screen reads balances, creates a balance when
-- missing, and updates entitled_days. Approval also updates used_days.
-- RLS continues to restrict write access to public.is_hr_admin().
grant select, insert, update on table public.leave_balances to authenticated;

-- The entitlement adjustment writes an audit event after a successful change.
-- Existing RLS policy requires actor_id = auth.uid().
grant insert on table public.audit_logs to authenticated;

-- Explicitly keep RLS enabled; no policy is broadened by this migration.
alter table public.leave_balances enable row level security;
alter table public.audit_logs enable row level security;
