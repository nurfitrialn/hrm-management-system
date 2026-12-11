-- Role-scoped payslip access. HRD/Super Admin can manage publication;
-- employees can read only their own published payslips and payroll details.
grant select, insert, update, delete on table public.payslips to authenticated;

drop policy if exists "payslips_hr_staff_manage" on public.payslips;
create policy "payslips_hr_staff_manage" on public.payslips
for all to authenticated
using (public.is_payroll_staff())
with check (public.is_payroll_staff());

drop policy if exists "payslips_employee_published_read" on public.payslips;
create policy "payslips_employee_published_read" on public.payslips
for select to authenticated
using (
  published_at is not null
  and exists (
    select 1 from public.payroll_details d
    join public.user_profiles p on p.employee_id = d.employee_id
    where d.id = payslips.payroll_detail_id
      and p.id = auth.uid()
      and p.is_active = true
  )
);

grant select on table public.payroll_details to authenticated;
drop policy if exists "payroll_details_payroll_staff" on public.payroll_details;
create policy "payroll_details_payroll_staff" on public.payroll_details
for select to authenticated
using (public.is_payroll_staff());

drop policy if exists "payroll_details_employee_published_read" on public.payroll_details;
create policy "payroll_details_employee_published_read" on public.payroll_details
for select to authenticated
using (
  exists (
    select 1 from public.user_profiles p
    join public.payslips s on s.payroll_detail_id = payroll_details.id
    where p.id = auth.uid()
      and p.employee_id = payroll_details.employee_id
      and p.is_active = true
      and s.published_at is not null
  )
);

grant select on table public.payroll_line_items to authenticated;
drop policy if exists "payroll_line_items_payroll_staff" on public.payroll_line_items;
create policy "payroll_line_items_payroll_staff" on public.payroll_line_items
for select to authenticated
using (public.is_payroll_staff());

drop policy if exists "payroll_line_items_employee_published_read" on public.payroll_line_items;
create policy "payroll_line_items_employee_published_read" on public.payroll_line_items
for select to authenticated
using (
  exists (
    select 1 from public.payroll_details d
    join public.user_profiles p on p.employee_id = d.employee_id
    join public.payslips s on s.payroll_detail_id = d.id
    where d.id = payroll_line_items.payroll_detail_id
      and p.id = auth.uid()
      and p.is_active = true
      and s.published_at is not null
  )
);
