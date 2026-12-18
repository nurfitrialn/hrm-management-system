-- Align the employee contract history type constraint with the contract UI and renewal RPC.
-- This only expands allowed values; no existing contract rows are modified.
alter table public.employee_contracts
  drop constraint if exists employee_contracts_contract_type_check;

alter table public.employee_contracts
  add constraint employee_contracts_contract_type_check
  check (contract_type in ('PKWT','PKWTT','PHL','PROBATION','OTHER'));

comment on column public.employee_contracts.contract_type is
'Employment contract type: PKWT, PKWTT, PHL, PROBATION, or OTHER.';
