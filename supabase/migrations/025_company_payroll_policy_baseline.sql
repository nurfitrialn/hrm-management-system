-- Company payroll policy baseline for PT Abdi Putra Pratama.
-- This stores only confirmed policy choices. It deliberately does NOT invent
-- overtime rates/formulas or enable payroll calculation.
create table if not exists public.company_payroll_policies (
  policy_code text primary key default 'DEFAULT' check (policy_code = 'DEFAULT'),
  pay_basis text not null default 'MIXED' check (pay_basis in ('MIXED')),
  period_start_day smallint not null default 29 check (period_start_day between 1 and 31),
  period_end_day smallint not null default 28 check (period_end_day between 1 and 31),
  payment_day smallint not null default 5 check (payment_day between 1 and 31),
  overtime_policy text not null default 'COMPANY' check (overtime_policy in ('COMPANY')),
  overtime_method_label text not null default 'jam mati',
  overtime_formula_status text not null default 'NEEDS_COMPANY_DEFINITION'
    check (overtime_formula_status in ('NEEDS_COMPANY_DEFINITION','VALIDATED')),
  overtime_formula jsonb not null default '{}'::jsonb,
  pph21_mode text not null default 'EXCLUDED' check (pph21_mode in ('EXCLUDED','EXTERNAL_INPUT','CALCULATED')),
  pph21_note text not null default 'PPh 21 tidak dihitung dalam payroll HRM; ditangani di luar sistem.',
  is_active boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.user_profiles(id)
);

insert into public.company_payroll_policies (
  policy_code, pay_basis, period_start_day, period_end_day, payment_day,
  overtime_policy, overtime_method_label, overtime_formula_status,
  overtime_formula, pph21_mode, pph21_note, is_active
) values (
  'DEFAULT', 'MIXED', 29, 28, 5,
  'COMPANY', 'jam mati', 'NEEDS_COMPANY_DEFINITION',
  '{}'::jsonb, 'EXCLUDED',
  'PPh 21 tidak dihitung dalam payroll HRM; ditangani di luar sistem.',
  true
)
on conflict (policy_code) do nothing;

alter table public.company_payroll_policies enable row level security;
grant select, insert, update on public.company_payroll_policies to authenticated;

drop policy if exists "company_payroll_policies_payroll_staff" on public.company_payroll_policies;
create policy "company_payroll_policies_payroll_staff"
on public.company_payroll_policies
for all to authenticated
using (public.is_payroll_staff())
with check (public.is_payroll_staff());

comment on table public.company_payroll_policies is
'Confirmed PT APP payroll policy baseline. Payroll calculation remains disabled until pending company rules are validated.';
comment on column public.company_payroll_policies.overtime_method_label is
'Literal company term supplied by HR: jam mati. Do not infer a rate or calculation formula from this label.';
comment on column public.company_payroll_policies.overtime_formula_status is
'Must be VALIDATED by HR/management before any payroll engine uses overtime.';
