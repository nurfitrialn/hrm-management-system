-- Optional employee master-data refinements. Existing 001 schema is retained.
-- NPK is the employee's unique company identifier. End date is required for
-- inactive/resigned/contract-ended records only when the HR team chooses to fill it.
create index if not exists idx_employees_status_name
  on public.employees (employment_status, full_name);
create index if not exists idx_employees_department
  on public.employees (department_id);
create index if not exists idx_employees_position
  on public.employees (position_id);
