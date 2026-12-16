-- Versioned payroll calculation policies for PT APP.
-- Approved effective-dated snapshots preserve the rules used by historical payroll periods.
create table if not exists public.payroll_calculation_policy_versions (
  id uuid primary key default gen_random_uuid(),
  effective_from date not null,
  prorata_mode text not null default 'FIXED' check (prorata_mode in ('FIXED')),
  absence_policy jsonb not null default '{}'::jsonb check (jsonb_typeof(absence_policy)='object'),
  pkwtt_paid_leave boolean not null default true,
  pkwtt_leave_reduces_transport boolean not null default true,
  transport_rules jsonb not null default '{"monthly_prorata":true,"distance_tiers":[{"max_km":9.9999,"daily_amount":10000},{"max_km":20,"daily_amount":15000},{"max_km":null,"daily_amount":20000}]}'::jsonb,
  overtime_policy jsonb not null default '{}'::jsonb check (jsonb_typeof(overtime_policy)='object'),
  rounding_policy jsonb not null default '{"method":"NONE","unit":1}'::jsonb,
  taxable_components text[] not null default '{}',
  pph21_mode text not null default 'EXCLUDED' check (pph21_mode in ('EXCLUDED','EXTERNAL_INPUT','CALCULATED')),
  status text not null default 'DRAFT' check (status in ('DRAFT','APPROVED','SUPERSEDED')),
  version integer not null,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  unique(version),
  unique(effective_from)
);
create index if not exists payroll_calculation_policy_versions_effective_idx
  on public.payroll_calculation_policy_versions(status,effective_from desc);
alter table public.payroll_calculation_policy_versions enable row level security;
drop policy if exists payroll_calculation_policy_versions_staff on public.payroll_calculation_policy_versions;
create policy payroll_calculation_policy_versions_staff
on public.payroll_calculation_policy_versions for select to authenticated
using (public.is_payroll_staff());
drop policy if exists payroll_calculation_policy_versions_insert_staff on public.payroll_calculation_policy_versions;
create policy payroll_calculation_policy_versions_insert_staff
on public.payroll_calculation_policy_versions for insert to authenticated
with check (created_by=auth.uid() and public.is_payroll_staff());
drop policy if exists payroll_calculation_policy_versions_approve_admin on public.payroll_calculation_policy_versions;
create policy payroll_calculation_policy_versions_approve_admin
on public.payroll_calculation_policy_versions for update to authenticated
using (public.is_hr_admin())
with check (public.is_hr_admin());
grant select,insert,update on public.payroll_calculation_policy_versions to authenticated;

-- Seed initial draft from already confirmed company decisions; leave uncertain categories unconfigured.
insert into public.payroll_calculation_policy_versions (
  effective_from, prorata_mode, absence_policy, pkwtt_paid_leave,
  pkwtt_leave_reduces_transport, transport_rules, overtime_policy,
  rounding_policy, taxable_components, pph21_mode, status, version,
  notes
)
select
  current_date, 'FIXED',
  coalesce(p.absence_policy,'{}'::jsonb),
  true, true,
  '{"monthly_prorata":true,"distance_tiers":[{"max_km":9.9999,"daily_amount":10000},{"max_km":20,"daily_amount":15000},{"max_km":null,"daily_amount":20000}]}'::jsonb,
  coalesce(p.overtime_formula,'{}'::jsonb),
  '{"method":"NONE","unit":1}'::jsonb,
  '{}',
  'EXCLUDED','DRAFT',
  coalesce((select max(version)+1 from public.payroll_calculation_policy_versions),1),
  'Draft awal dari keputusan HRD: prorata 20/25 hari per karyawan, PPh 21 ditunda, cuti PKWTT tetap dibayar dan transport diprorata.'
from public.company_payroll_policies p
where p.policy_code='DEFAULT'
and not exists(select 1 from public.payroll_calculation_policy_versions);
