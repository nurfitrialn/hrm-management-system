-- Allow multiple policy categories to take effect on the same date.
-- Keep the version number globally unique; effective_from is not globally unique
-- because each category has its own version history.
alter table public.payroll_calculation_policy_versions
  drop constraint if exists payroll_calculation_policy_versions_effective_from_key;

create index if not exists payroll_calculation_policy_versions_section_effective_idx
  on public.payroll_calculation_policy_versions(policy_section, status, effective_from desc);

comment on column public.payroll_calculation_policy_versions.effective_from is
  'Effective date for this version within its policy section; different sections may share the same date.';
