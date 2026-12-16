-- Additional payroll deductions for PT APP.
-- Records are stored as dated employee salary components and are included in Payroll Preview.
-- Categories: attendance, advance/loan, penalties, and other deductions.

insert into public.salary_components (code,name,component_type,calculation_method,is_taxable,is_active)
values
 ('POT_ABSEN','Potongan Absensi','DEDUCTION','FIXED',false,true),
 ('POT_KASBON','Potongan Kasbon','DEDUCTION','FIXED',false,true),
 ('POT_DENDA','Potongan Denda','DEDUCTION','FIXED',false,true),
 ('POT_LAINNYA','Potongan Lainnya','DEDUCTION','FIXED',false,true)
on conflict (code) do update
set name=excluded.name,
    component_type='DEDUCTION',
    is_active=true;

-- HRD/Super Admin access is inherited from the existing employee_salary_components RLS policy.
grant select, insert, update, delete on table public.employee_salary_components to authenticated;
