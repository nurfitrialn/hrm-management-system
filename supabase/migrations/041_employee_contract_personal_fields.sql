-- Personal identity and project fields used by the PHL contract print template.
alter table public.employees
  add column if not exists birth_place text,
  add column if not exists birth_date date,
  add column if not exists address text,
  add column if not exists nik text;

alter table public.employee_contracts
  add column if not exists project text;

create index if not exists idx_employees_nik on public.employees(nik)
where nik is not null;
