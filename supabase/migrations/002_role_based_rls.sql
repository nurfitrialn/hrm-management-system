-- Role-scoped access policies for HRM.
-- Roles are provisioned by a trusted administrator; users cannot self-assign roles.

create or replace function public.current_app_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role from public.user_profiles
  where id = auth.uid() and is_active = true
  limit 1
$$;

create or replace function public.current_employee_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select employee_id from public.user_profiles
  where id = auth.uid() and is_active = true
  limit 1
$$;

create or replace function public.is_hr_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_app_role() in ('SUPER_ADMIN','ADMIN','HRD'), false)
$$;

create or replace function public.is_payroll_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_app_role() in ('SUPER_ADMIN','ADMIN','HRD','FINANCE'), false)
$$;

revoke all on function public.current_app_role() from public;
revoke all on function public.current_employee_id() from public;
revoke all on function public.is_hr_admin() from public;
revoke all on function public.is_payroll_staff() from public;
grant execute on function public.current_app_role() to authenticated;
grant execute on function public.current_employee_id() to authenticated;
grant execute on function public.is_hr_admin() to authenticated;
grant execute on function public.is_payroll_staff() to authenticated;

-- User profiles: users can read their own profile; HR admins can read all.
create policy "profile_select_self_or_hr" on public.user_profiles
for select to authenticated
using (id = auth.uid() or public.is_hr_admin());

-- Organization and master data.
drop policy if exists "departments_read_authenticated"
on public.departments;

create policy "departments_read_authenticated"
on public.departments
for select to authenticated
using (true);

drop policy if exists "departments_manage_hr"
on public.departments;

create policy "departments_manage_hr"
on public.departments
for all to authenticated
using (public.is_hr_admin())
with check (public.is_hr_admin());

create policy "positions_read_authenticated" on public.positions
for select to authenticated using (true);
create policy "positions_manage_hr" on public.positions
for all to authenticated using (public.is_hr_admin()) with check (public.is_hr_admin());

create policy "shifts_read_authenticated" on public.shifts
for select to authenticated using (true);
create policy "shifts_manage_hr" on public.shifts
for all to authenticated using (public.is_hr_admin()) with check (public.is_hr_admin());

create policy "leave_types_read_authenticated" on public.leave_types
for select to authenticated using (true);
create policy "leave_types_manage_hr" on public.leave_types
for all to authenticated using (public.is_hr_admin()) with check (public.is_hr_admin());

-- Employee records.
create policy "employees_read_scoped" on public.employees
for select to authenticated
using (public.is_hr_admin() or id = public.current_employee_id());
create policy "employees_manage_hr" on public.employees
for all to authenticated
using (public.is_hr_admin()) with check (public.is_hr_admin());

create policy "schedules_read_scoped" on public.work_schedules
for select to authenticated
using (public.is_hr_admin() or employee_id = public.current_employee_id());
create policy "schedules_manage_hr" on public.work_schedules
for all to authenticated
using (public.is_hr_admin()) with check (public.is_hr_admin());

-- Fingerprint raw data is restricted to HR administrators.
create policy "attendance_imports_hr_only" on public.attendance_imports
for all to authenticated
using (public.is_hr_admin()) with check (public.is_hr_admin());
create policy "attendance_raw_logs_hr_only" on public.attendance_raw_logs
for all to authenticated
using (public.is_hr_admin()) with check (public.is_hr_admin());

create policy "attendance_read_scoped" on public.attendance_records
for select to authenticated
using (public.is_hr_admin() or employee_id = public.current_employee_id());
create policy "attendance_manage_hr" on public.attendance_records
for all to authenticated
using (public.is_hr_admin()) with check (public.is_hr_admin());

-- Leave and overtime.
create policy "leave_requests_read_scoped" on public.leave_requests
for select to authenticated
using (public.is_hr_admin() or employee_id = public.current_employee_id());
create policy "leave_requests_submit_self" on public.leave_requests
for insert to authenticated
with check (employee_id = public.current_employee_id());
create policy "leave_requests_manage_hr" on public.leave_requests
for update to authenticated
using (public.is_hr_admin()) with check (public.is_hr_admin());

create policy "leave_balances_read_scoped" on public.leave_balances
for select to authenticated
using (public.is_hr_admin() or employee_id = public.current_employee_id());
create policy "leave_balances_manage_hr" on public.leave_balances
for all to authenticated
using (public.is_hr_admin()) with check (public.is_hr_admin());

create policy "overtime_read_scoped" on public.overtime_records
for select to authenticated
using (public.is_hr_admin() or employee_id = public.current_employee_id());
create policy "overtime_submit_self" on public.overtime_records
for insert to authenticated
with check (employee_id = public.current_employee_id());
create policy "overtime_manage_hr" on public.overtime_records
for update to authenticated
using (public.is_hr_admin()) with check (public.is_hr_admin());

-- Compensation and payroll: never expose to ordinary employees except their own payroll detail/payslip.
create policy "compensation_payroll_staff" on public.employee_compensation
for all to authenticated
using (public.is_payroll_staff()) with check (public.is_payroll_staff());
create policy "salary_components_payroll_staff" on public.salary_components
for all to authenticated
using (public.is_payroll_staff()) with check (public.is_payroll_staff());
create policy "employee_salary_components_payroll_staff" on public.employee_salary_components
for all to authenticated
using (public.is_payroll_staff()) with check (public.is_payroll_staff());

create policy "payroll_periods_payroll_staff" on public.payroll_periods
for all to authenticated
using (public.is_payroll_staff()) with check (public.is_payroll_staff());
create policy "payroll_runs_payroll_staff" on public.payroll_runs
for all to authenticated
using (public.is_payroll_staff()) with check (public.is_payroll_staff());
create policy "payroll_details_read_scoped" on public.payroll_details
for select to authenticated
using (public.is_payroll_staff() or employee_id = public.current_employee_id());
create policy "payroll_details_manage_staff" on public.payroll_details
for all to authenticated
using (public.is_payroll_staff()) with check (public.is_payroll_staff());

create policy "payroll_line_items_read_scoped" on public.payroll_line_items
for select to authenticated
using (
  public.is_payroll_staff()
  or exists (
    select 1 from public.payroll_details pd
    where pd.id = payroll_detail_id
      and pd.employee_id = public.current_employee_id()
  )
);
create policy "payroll_line_items_manage_staff" on public.payroll_line_items
for all to authenticated
using (public.is_payroll_staff()) with check (public.is_payroll_staff());

create policy "payslips_read_scoped" on public.payslips
for select to authenticated
using (
  public.is_payroll_staff()
  or exists (
    select 1 from public.payroll_details pd
    where pd.id = payroll_detail_id
      and pd.employee_id = public.current_employee_id()
  )
);
create policy "payslips_manage_staff" on public.payslips
for all to authenticated
using (public.is_payroll_staff()) with check (public.is_payroll_staff());

create policy "audit_logs_admin_only" on public.audit_logs
for select to authenticated
using (public.current_app_role() in ('SUPER_ADMIN','ADMIN'));
create policy "audit_logs_insert_authenticated" on public.audit_logs
for insert to authenticated
with check (actor_id = auth.uid());
