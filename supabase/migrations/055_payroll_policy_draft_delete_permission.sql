-- Allow HR admins to delete draft payroll calculation policy versions only.
-- Approved/superseded policy history remains protected.
drop policy if exists payroll_calculation_policy_versions_delete_draft_admin
  on public.payroll_calculation_policy_versions;

create policy payroll_calculation_policy_versions_delete_draft_admin
on public.payroll_calculation_policy_versions
for delete
to authenticated
using (
  public.is_hr_admin()
  and status = 'DRAFT'
);

grant delete on public.payroll_calculation_policy_versions to authenticated;
