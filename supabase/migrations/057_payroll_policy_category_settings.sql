-- Add section-specific policy snapshots for the payroll policy workspace.
alter table public.payroll_calculation_policy_versions
  add column if not exists policy_section text not null default 'general'
    check (policy_section in ('salary','absence','leave','transport','overtime','bpjs','tax','general')),
  add column if not exists salary_settings jsonb not null default
    '{"pay_basis":"MIXED","period_start_day":29,"period_end_day":28,"payment_day":5,"monthly_prorata":"FIXED_20_25"}'::jsonb
    check (jsonb_typeof(salary_settings)='object');

comment on column public.payroll_calculation_policy_versions.policy_section is
  'Policy category saved by the separate HR payroll policy form.';
comment on column public.payroll_calculation_policy_versions.salary_settings is
  'Versioned salary basis, payroll cut-off, payment day and fixed 20/25-day prorata policy.';
