-- Grant table privileges to authenticated users; row access remains restricted by RLS.
grant select, insert, update, delete
on table public.plant1_absence_decisions
to authenticated;

-- Ensure the client role can resolve objects in the public schema.
grant usage on schema public to authenticated;
