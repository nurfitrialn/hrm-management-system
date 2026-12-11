-- Record the newly confirmed PT APP choice: calculate PPh 21 after gross earnings.
-- This only stores the policy choice; it does not implement or activate tax calculation.
update public.company_payroll_policies
set pph21_mode = 'CALCULATED',
    pph21_note = 'PPh 21 dihitung setelah total penghasilan bruto ditentukan. Metode, data PTKP/TER, komponen bruto kena pajak, dan rekonsiliasi masa pajak terakhir wajib divalidasi sebelum kalkulasi diaktifkan.',
    updated_at = now()
where policy_code = 'DEFAULT';

comment on column public.company_payroll_policies.pph21_mode is
'CALCULATED means PPh 21 is intended to be calculated after gross earnings; tax computation remains blocked until employee tax data and applicable rules are validated.';
