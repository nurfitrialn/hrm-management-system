-- Store the BPJS company-policy snapshot separately from individual employee deductions.
alter table public.payroll_calculation_policy_versions
  add column if not exists bpjs_settings jsonb not null default '{"status":"NOT_CONFIGURED"}'::jsonb
  check (jsonb_typeof(bpjs_settings)='object');

comment on column public.payroll_calculation_policy_versions.bpjs_settings is
  'Versioned BPJS Kesehatan and BPJS Ketenagakerjaan contribution policy, wage bases, caps and employer/employee shares.';
