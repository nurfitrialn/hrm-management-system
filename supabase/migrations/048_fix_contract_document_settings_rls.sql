-- Fix document settings RLS for the shared contract template.
-- The template is a company-level document, not an employee-owned document.
-- Keep the existing employee-folder upload path available for individual contracts.

drop policy if exists employee_contract_documents_upload_hr on storage.objects;
create policy employee_contract_documents_upload_hr
on storage.objects for insert to authenticated
with check (
  bucket_id = 'employee-contracts'
  and public.is_hr_admin()
  and lower(storage.extension(name)) in ('pdf', 'jpg', 'jpeg', 'png')
  and (
    (storage.foldername(name))[1] = 'templates'
    or (storage.foldername(name))[1] in (
      select e.id::text from public.employees e
    )
  )
);

-- Make the company settings write policy explicitly match the active app role.
-- This covers both first-time INSERT (upsert) and subsequent UPDATE.
drop policy if exists "company_settings_insert_super_admin" on public.company_settings;
create policy "company_settings_insert_super_admin"
on public.company_settings for insert to authenticated
with check (
  public.current_app_role() = 'SUPER_ADMIN'
  and updated_by = auth.uid()
);

drop policy if exists "company_settings_update_super_admin" on public.company_settings;
create policy "company_settings_update_super_admin"
on public.company_settings for update to authenticated
using (public.current_app_role() = 'SUPER_ADMIN')
with check (
  public.current_app_role() = 'SUPER_ADMIN'
  and updated_by = auth.uid()
);
