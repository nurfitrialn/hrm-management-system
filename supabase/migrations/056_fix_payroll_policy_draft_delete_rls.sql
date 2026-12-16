-- Correct role helper and allow authorized HR users to delete DRAFT policy versions only.
-- Does not allow deletion of APPROVED or SUPERSEDED policy history.
drop policy if exists payroll_calculation_policy_versions_delete_draft_admin
  on public.payroll_calculation_policy_versions;

create policy payroll_calculation_policy_versions_delete_draft_admin
on public.payroll_calculation_policy_versions
for delete
to authenticated
using (
  status = 'DRAFT'
  and exists (
    select 1
    from public.user_profiles p
    where p.id = auth.uid()
      and p.is_active = true
      and upper(p.role) in ('SUPER_ADMIN', 'HRD', 'HR_ADMIN')
  )
);

grant delete on public.payroll_calculation_policy_versions to authenticated;
