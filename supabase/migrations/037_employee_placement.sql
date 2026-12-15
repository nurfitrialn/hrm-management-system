-- Add employee workplace placement field.
alter table public.employees
  add column if not exists placement text;

comment on column public.employees.placement is
  'Employee work placement, e.g. Plant 1, Plant 2, or production area.';
