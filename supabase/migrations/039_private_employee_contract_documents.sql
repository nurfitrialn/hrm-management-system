-- Private storage for employee contract documents.
-- Only active Super Admin and HRD profiles may access files in this bucket.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'employee-contracts',
  'employee-contracts',
  false,
  10485760,
  array['application/pdf', 'image/jpeg', 'image/png']
)
on conflict (id) do update set
  public = false,
  file_size_limit = 10485760,
  allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png'];

drop policy if exists employee_contract_documents_read_hr on storage.objects;
create policy employee_contract_documents_read_hr
on storage.objects for select to authenticated
using (
  bucket_id = 'employee-contracts'
  and public.is_hr_admin()
);

drop policy if exists employee_contract_documents_upload_hr on storage.objects;
create policy employee_contract_documents_upload_hr
on storage.objects for insert to authenticated
with check (
  bucket_id = 'employee-contracts'
  and public.is_hr_admin()
  and (storage.foldername(name))[1] in (
    select e.id::text
    from public.employees e
  )
  and lower(storage.extension(name)) in ('pdf', 'jpg', 'jpeg', 'png')
);

drop policy if exists employee_contract_documents_update_hr on storage.objects;
create policy employee_contract_documents_update_hr
on storage.objects for update to authenticated
using (
  bucket_id = 'employee-contracts'
  and public.is_hr_admin()
)
with check (
  bucket_id = 'employee-contracts'
  and public.is_hr_admin()
  and lower(storage.extension(name)) in ('pdf', 'jpg', 'jpeg', 'png')
);

drop policy if exists employee_contract_documents_delete_hr on storage.objects;
create policy employee_contract_documents_delete_hr
on storage.objects for delete to authenticated
using (
  bucket_id = 'employee-contracts'
  and public.is_hr_admin()
);

comment on bucket employee-contracts is
'Private HR contract documents. Access is restricted to active Super Admin and HRD via the is_hr_admin() policy.';
