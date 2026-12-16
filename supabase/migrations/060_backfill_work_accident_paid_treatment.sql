-- Ensure approved work-accident absences carry an explicit paid payroll treatment.
alter table public.sickness_records
  add column if not exists payroll_treatment text
  check (payroll_treatment is null or payroll_treatment in ('PAID','UNPAID','REVIEW_REQUIRED'));

-- Backfill already-approved work accident cases created before this policy integration.
update public.sickness_records
set payroll_treatment = 'PAID',
    payment_status = 'PAID'
where sick_category = 'WORK_ACCIDENT'
  and is_approved = true
  and coalesce(payroll_treatment,'') <> 'PAID';

comment on column public.sickness_records.payroll_treatment is
  'Approved payroll treatment; work accidents are paid and SKD follows approved company monthly entitlement.';
