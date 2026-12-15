-- Add the project field required by the supplied PHL contract template.
alter table public.employee_contracts
  add column if not exists project text;

comment on column public.employee_contracts.project is
'Project name printed in the PHL employment contract template.';
