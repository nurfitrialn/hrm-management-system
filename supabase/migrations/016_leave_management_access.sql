-- HRM: grant table privileges for the Cuti & Izin module.
-- Row-level access remains restricted by the existing RLS policies.
grant select, insert, update, delete on table public.leave_requests to authenticated;
grant select on table public.leave_types to authenticated;
grant select on table public.employees to authenticated;

-- Reassert HR-only read and write policies for leave requests.
drop policy if exists "leave_requests_read_scoped" on public.leave_requests;
create policy "leave_requests_read_scoped" on public.leave_requests
for select to authenticated
using (public.is_hr_admin());

drop policy if exists "leave_requests_manage_hr" on public.leave_requests;
create policy "leave_requests_manage_hr" on public.leave_requests
for all to authenticated
using (public.is_hr_admin())
with check (public.is_hr_admin());

-- Leave type definitions are readable to authenticated users;
-- management remains limited to HR administrators.
grant select on table public.leave_types to authenticated;
