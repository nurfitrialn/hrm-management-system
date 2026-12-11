-- Delete permissions for attendance, overtime, leave and employee maintenance.
-- Payroll records remain protected by their existing history/foreign-key safeguards.
do $$
declare
  t text;
begin
  foreach t in array array['attendance_records','overtime_records','leave_requests'] loop
    execute format('drop policy if exists %I on public.%I', t||'_delete_admin_hrd', t);
    execute format(
      'create policy %I on public.%I for delete to authenticated using (exists (select 1 from public.user_profiles p where p.id = auth.uid() and p.is_active = true and p.role in (''SUPER_ADMIN'',''HRD'')))',
      t||'_delete_admin_hrd', t
    );
  end loop;
end $$;

-- Employee master data is intentionally not granted DELETE here:
-- employee records should be marked INACTIVE/RESIGNED to preserve payroll and attendance history.
