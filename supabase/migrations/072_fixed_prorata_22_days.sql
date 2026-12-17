-- PT APP fixed prorata revision: 22-day standard.
-- Existing employee_compensation records and processed payroll snapshots are deliberately not rewritten.
-- New monthly compensation records default to 22 days; HR may explicitly choose 25 where applicable.

alter table public.employee_compensation
  drop constraint if exists employee_compensation_monthly_prorata_days_check;

alter table public.employee_compensation
  add constraint employee_compensation_monthly_prorata_days_check
  check (
    (pay_type = 'MONTHLY' and monthly_prorata_days in (20, 22, 25))
    or (pay_type = 'DAILY' and monthly_prorata_days is null)
  ) not valid;

alter table public.employee_compensation
  alter column monthly_prorata_days set default 22;

comment on column public.employee_compensation.monthly_prorata_days is
'Fixed prorata denominator for monthly-paid employees. New default: 22 days from 2026-12-17. Existing 20/25-day compensation records retain their saved basis; HR may explicitly select 25 for applicable employees.';

-- Create a new versioned calculation policy rather than rewriting an approved policy or payroll history.
-- If a policy version already exists for this effective date, do not create a duplicate.
insert into public.payroll_calculation_policy_versions (
  effective_from,
  prorata_mode,
  absence_policy,
  pkwtt_paid_leave,
  pkwtt_leave_reduces_transport,
  transport_rules,
  overtime_policy,
  rounding_policy,
  taxable_components,
  pph21_mode,
  status,
  version,
  notes,
  salary_settings,
  bpjs_settings
)
select
  date '2026-12-17',
  'FIXED',
  coalesce(p.absence_policy, '{}'::jsonb),
  true,
  true,
  coalesce(p.transport_rules, '{"monthly_prorata":true,"distance_tiers":[{"max_km":9.9999,"daily_amount":10000},{"max_km":20,"daily_amount":15000},{"max_km":null,"daily_amount":20000}]}'::jsonb),
  coalesce(p.overtime_policy, p.overtime_formula, '{}'::jsonb),
  coalesce(p.rounding_policy, '{"method":"NONE","unit":1}'::jsonb),
  coalesce(p.taxable_components, '{}'::text[]),
  coalesce(p.pph21_mode, 'EXCLUDED'),
  'DRAFT',
  coalesce((select max(version)+1 from public.payroll_calculation_policy_versions), 1),
  'Revisi kebijakan HRD: Fixed Prorata bulanan standar berubah menjadi 22 hari mulai 17 Desember 2026. Basis 25 hari tetap dapat dipilih untuk karyawan yang ditetapkan. Record kompensasi dan payroll historis tidak diubah.',
  coalesce(p.salary_settings, '{}'::jsonb),
  coalesce(p.bpjs_settings, '{}'::jsonb)
from public.company_payroll_policies p
where p.policy_code = 'DEFAULT'
  and not exists (
    select 1 from public.payroll_calculation_policy_versions v
    where v.effective_from = date '2026-12-17'
  );

-- The policy must be approved through the existing payroll policy approval workflow before use.
