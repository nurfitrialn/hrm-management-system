-- Fix authenticated read permissions for the HRD late-dispensation workflow.
-- Row-level security policies from migration 085 remain the authorization boundary:
-- HRD/SUPER_ADMIN can read all rows; employees can read only their own rows.

grant select on table
  public.attendance_late_exemptions,
  public.attendance_late_exemption_audit
to authenticated;

comment on table public.attendance_late_exemptions is
  'Late attendance dispensation requests. Authenticated SELECT is restricted by RLS policies.';

comment on table public.attendance_late_exemption_audit is
  'Audit history for late attendance dispensation. Authenticated SELECT is restricted by RLS policies.';
