-- Break the circular RLS dependency between payroll_details and payslips.
-- SECURITY DEFINER lets this narrowly-scoped ownership check read the related
-- rows without recursively invoking their RLS policies.
create or replace function public.can_read_published_payroll_detail(p_detail_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
set row_security = off
as $$
  select exists (
    select 1
    from public.payroll_details d
    join public.user_profiles p on p.employee_id = d.employee_id
    join public.payslips s on s.payroll_detail_id = d.id
    where d.id = p_detail_id
      and p.id = auth.uid()
      and p.is_active = true
      and s.published_at is not null
  );
$$;

revoke all on function public.can_read_published_payroll_detail(uuid) from public;
grant execute on function public.can_read_published_payroll_detail(uuid) to authenticated;

drop policy if exists "payslips_employee_published_read" on public.payslips;
create policy "payslips_employee_published_read" on public.payslips
for select to authenticated
using (
  published_at is not null
  and public.can_read_published_payroll_detail(payroll_detail_id)
);

drop policy if exists "payroll_details_employee_published_read" on public.payroll_details;
create policy "payroll_details_employee_published_read" on public.payroll_details
for select to authenticated
using (public.can_read_published_payroll_detail(id));

drop policy if exists "payroll_line_items_employee_published_read" on public.payroll_line_items;
create policy "payroll_line_items_employee_published_read" on public.payroll_line_items
for select to authenticated
using (public.can_read_published_payroll_detail(payroll_detail_id));
