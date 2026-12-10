-- HRM access policy update: only SUPER_ADMIN and HRD may use the system.
-- Employees and other legacy roles are denied operational data access.
-- Existing authentication accounts remain in auth.users; approval is controlled by user_profiles.

create or replace function public.is_hr_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_app_role() in ('SUPER_ADMIN','HRD'), false)
$$;

create or replace function public.is_payroll_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_app_role() in ('SUPER_ADMIN','HRD'), false)
$$;

-- Recreate profile read policy. Users may read only their own profile;
-- SUPER_ADMIN and HRD may read profiles for account administration.
grant select on public.user_profiles to authenticated;
drop policy if exists "profile_select_self_or_hr" on public.user_profiles;
create policy "profile_select_self_or_hr" on public.user_profiles
for select to authenticated
using (id = auth.uid() or public.is_hr_admin());

-- Remove self-service operational inserts: employees do not log in to this HRM.
drop policy if exists "leave_requests_submit_self" on public.leave_requests;
drop policy if exists "overtime_submit_self" on public.overtime_records;

-- Narrow the legacy role audit policy.
drop policy if exists "audit_logs_admin_only" on public.audit_logs;
create policy "audit_logs_admin_only" on public.audit_logs
for select to authenticated
using (public.current_app_role() = 'SUPER_ADMIN');

-- Limit all previously broad payroll grants/policies to the two allowed roles.
drop policy if exists "compensation_payroll_staff" on public.employee_compensation;
create policy "compensation_payroll_staff" on public.employee_compensation
for all to authenticated using (public.is_payroll_staff()) with check (public.is_payroll_staff());

drop policy if exists "salary_components_payroll_staff" on public.salary_components;
create policy "salary_components_payroll_staff" on public.salary_components
for all to authenticated using (public.is_payroll_staff()) with check (public.is_payroll_staff());

drop policy if exists "employee_salary_components_payroll_staff" on public.employee_salary_components;
create policy "employee_salary_components_payroll_staff" on public.employee_salary_components
for all to authenticated using (public.is_payroll_staff()) with check (public.is_payroll_staff());

drop policy if exists "payroll_periods_payroll_staff" on public.payroll_periods;
create policy "payroll_periods_payroll_staff" on public.payroll_periods
for all to authenticated using (public.is_payroll_staff()) with check (public.is_payroll_staff());

drop policy if exists "payroll_runs_payroll_staff" on public.payroll_runs;
create policy "payroll_runs_payroll_staff" on public.payroll_runs
for all to authenticated using (public.is_payroll_staff()) with check (public.is_payroll_staff());

drop policy if exists "payroll_details_read_scoped" on public.payroll_details;
create policy "payroll_details_read_scoped" on public.payroll_details
for select to authenticated using (public.is_payroll_staff());

drop policy if exists "payroll_details_manage_staff" on public.payroll_details;
create policy "payroll_details_manage_staff" on public.payroll_details
for all to authenticated using (public.is_payroll_staff()) with check (public.is_payroll_staff());

drop policy if exists "payroll_line_items_read_scoped" on public.payroll_line_items;
create policy "payroll_line_items_read_scoped" on public.payroll_line_items
for select to authenticated
using (
  public.is_payroll_staff()
  and exists (
    select 1 from public.payroll_details pd
    where pd.id = payroll_detail_id
  )
);

drop policy if exists "payroll_line_items_manage_staff" on public.payroll_line_items;
create policy "payroll_line_items_manage_staff" on public.payroll_line_items
for all to authenticated using (public.is_payroll_staff()) with check (public.is_payroll_staff());

drop policy if exists "payslips_read_scoped" on public.payslips;
create policy "payslips_read_scoped" on public.payslips
for select to authenticated
using (public.is_payroll_staff());

drop policy if exists "payslips_manage_staff" on public.payslips;
create policy "payslips_manage_staff" on public.payslips
for all to authenticated using (public.is_payroll_staff()) with check (public.is_payroll_staff());

-- Restrict sensitive employee-level access to SUPER_ADMIN and HRD.
drop policy if exists "employees_read_scoped" on public.employees;
create policy "employees_read_scoped" on public.employees
for select to authenticated using (public.is_hr_admin());

drop policy if exists "employees_manage_hr" on public.employees;
create policy "employees_manage_hr" on public.employees
for all to authenticated using (public.is_hr_admin()) with check (public.is_hr_admin());

drop policy if exists "schedules_read_scoped" on public.work_schedules;
create policy "schedules_read_scoped" on public.work_schedules
for select to authenticated using (public.is_hr_admin());

drop policy if exists "schedules_manage_hr" on public.work_schedules;
create policy "schedules_manage_hr" on public.work_schedules
for all to authenticated using (public.is_hr_admin()) with check (public.is_hr_admin());

drop policy if exists "attendance_read_scoped" on public.attendance_records;
create policy "attendance_read_scoped" on public.attendance_records
for select to authenticated using (public.is_hr_admin());

drop policy if exists "attendance_manage_hr" on public.attendance_records;
create policy "attendance_manage_hr" on public.attendance_records
for all to authenticated using (public.is_hr_admin()) with check (public.is_hr_admin());

drop policy if exists "leave_requests_read_scoped" on public.leave_requests;
create policy "leave_requests_read_scoped" on public.leave_requests
for select to authenticated using (public.is_hr_admin());

drop policy if exists "leave_requests_manage_hr" on public.leave_requests;
create policy "leave_requests_manage_hr" on public.leave_requests
for all to authenticated using (public.is_hr_admin()) with check (public.is_hr_admin());

drop policy if exists "leave_balances_read_scoped" on public.leave_balances;
create policy "leave_balances_read_scoped" on public.leave_balances
for select to authenticated using (public.is_hr_admin());

drop policy if exists "leave_balances_manage_hr" on public.leave_balances;
create policy "leave_balances_manage_hr" on public.leave_balances
for all to authenticated using (public.is_hr_admin()) with check (public.is_hr_admin());

drop policy if exists "overtime_read_scoped" on public.overtime_records;
create policy "overtime_read_scoped" on public.overtime_records
for select to authenticated using (public.is_hr_admin());

drop policy if exists "overtime_manage_hr" on public.overtime_records;
create policy "overtime_manage_hr" on public.overtime_records
for all to authenticated using (public.is_hr_admin()) with check (public.is_hr_admin());

-- Explicitly deny access for legacy roles by using the scoped policies above.
