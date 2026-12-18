-- Payroll calculation support fields for transparent transport calculation.
-- Additive only: do not rewrite compensation, attendance, or historical payroll rows.
alter table public.employees
  add column if not exists transport_distance_km numeric(8,2);

comment on column public.employees.transport_distance_km is
  'One-way employee commute distance in kilometers used by approved daily-distance transport payroll policy. NULL means HR validation is required.';
