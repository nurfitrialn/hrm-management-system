-- Ensure employee personal identity fields used by the HRM master page and PHL print template exist.
-- Safe to run more than once; existing employee rows and values are preserved.
alter table public.employees
  add column if not exists birth_place text,
  add column if not exists birth_date date,
  add column if not exists address text,
  add column if not exists nik text;

create index if not exists idx_employees_nik
  on public.employees(nik)
  where nik is not null;

alter table public.employee_contracts
  add column if not exists project text;

notify pgrst, 'reload schema';
