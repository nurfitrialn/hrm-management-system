-- Read-only access for payroll reports, restricted to active Super Admin and HRD.
grant select on table public.payroll_runs to authenticated;
grant select on table public.payroll_details to authenticated;
grant select on table public.payroll_line_items to authenticated;

drop policy if exists "payroll_runs_read_payroll_staff" on public.payroll_runs;
create policy "payroll_runs_read_payroll_staff" on public.payroll_runs
for select to authenticated
using (public.is_payroll_staff());

drop policy if exists "payroll_details_read_payroll_staff" on public.payroll_details;
create policy "payroll_details_read_payroll_staff" on public.payroll_details
for select to authenticated
using (public.is_payroll_staff());

drop policy if exists "payroll_line_items_read_payroll_staff" on public.payroll_line_items;
create policy "payroll_line_items_read_payroll_staff" on public.payroll_line_items
for select to authenticated
using (public.is_payroll_staff());
