-- Align the stored overtime description with the confirmed PT APP policy.
-- "Tarif per jam" is the chosen method; the numeric rate and detailed rules
-- remain unset until HR/management supplies and approves them.
update public.company_payroll_policies
set overtime_method_label = 'Tarif per jam',
    overtime_formula_status = 'NEEDS_COMPANY_DEFINITION',
    overtime_formula = '{}'::jsonb,
    updated_at = now()
where policy_code = 'DEFAULT';

comment on column public.company_payroll_policies.overtime_method_label is
'Confirmed method: hourly tariff. The numeric hourly rate and day-type rules still require company confirmation.';
