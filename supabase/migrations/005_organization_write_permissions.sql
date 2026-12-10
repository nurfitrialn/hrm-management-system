-- Allow authenticated HR administrators to create and update organization master data.
-- Row-level security policies still restrict writes to HR admin roles.
grant select, insert, update on public.departments to authenticated;
grant select, insert, update on public.positions to authenticated;
