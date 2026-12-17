-- PT APP payroll calculation decisions: fixed monthly prorata basis and deferred PPh 21.
-- Prorata basis is stored on each effective compensation record because employees may use 20 or 25 days.
alter table public.employee_compensation
  add column if not exists monthly_prorata_days smallint;

alter table public.employee_compensation
  drop constraint if exists employee_compensation_monthly_prorata_days_check;

alter table public.employee_compensation
  add constraint employee_compensation_monthly_prorata_days_check
  check (
    (pay_type = 'MONTHLY' and monthly_prorata_days in (20, 22, 25))
    or (pay_type = 'DAILY' and monthly_prorata_days is null)
  ) not valid;

-- Existing monthly records are left NULL until HR assigns the correct 20/25-day group.
-- They must not be silently assigned a default denominator.
alter table public.company_payroll_policies
  add column if not exists absence_policy jsonb not null default '{}'::jsonb;

alter table public.company_payroll_policies
  drop constraint if exists company_payroll_policies_absence_policy_object;

alter table public.company_payroll_policies
  add constraint company_payroll_policies_absence_policy_object
  check (jsonb_typeof(absence_policy) = 'object');

update public.company_payroll_policies
set pph21_mode = 'EXCLUDED',
    pph21_note = 'PPh 21 ditunda (later); tidak dihitung dan tidak dipotong otomatis pada tahap ini.',
    absence_policy = coalesce(absence_policy, '{}'::jsonb),
    updated_at = now()
where policy_code = 'DEFAULT';

comment on column public.employee_compensation.monthly_prorata_days is
'Fixed prorata denominator for monthly-paid employee: 20, 22, or 25 days. Existing employee compensation records retain their saved basis; new standard is 22 days from 2026-12-17 unless HR selects 25.';
comment on column public.company_payroll_policies.absence_policy is
'Approved absence-pay treatment by attendance/leave category. Empty categories are not assumed paid or unpaid; HR must configure and approve them before payroll finalization.';
