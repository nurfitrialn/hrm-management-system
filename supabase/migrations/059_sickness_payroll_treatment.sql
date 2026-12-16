
-- Payroll absence policy: SKD uses a monthly paid-day entitlement;
-- work accident records are treated as paid leave/absence for payroll preview.
alter table public.sickness_records
  add column if not exists payroll_treatment text
  check (payroll_treatment is null or payroll_treatment in ('PAID','UNPAID','REVIEW_REQUIRED'));

comment on column public.sickness_records.payroll_treatment is
  'Payroll treatment determined from the approved company absence policy; independent from evidence/verification status.';

-- Keep legacy payment_status values valid; this column provides an explicit payroll decision.
