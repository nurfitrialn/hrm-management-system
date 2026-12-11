-- Storage bucket for scans/photos of paper leave forms.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('leave-documents','leave-documents',false,10485760,array['application/pdf','image/png','image/jpeg'])
on conflict (id) do update set
  public=false,
  file_size_limit=10485760,
  allowed_mime_types=array['application/pdf','image/png','image/jpeg'];

drop policy if exists "leave_documents_hr_read" on storage.objects;
create policy "leave_documents_hr_read" on storage.objects
for select to authenticated
using (bucket_id='leave-documents' and public.is_hr_admin());

drop policy if exists "leave_documents_hr_insert" on storage.objects;
create policy "leave_documents_hr_insert" on storage.objects
for insert to authenticated
with check (bucket_id='leave-documents' and public.is_hr_admin());

drop policy if exists "leave_documents_hr_update" on storage.objects;
create policy "leave_documents_hr_update" on storage.objects
for update to authenticated
using (bucket_id='leave-documents' and public.is_hr_admin())
with check (bucket_id='leave-documents' and public.is_hr_admin());

drop policy if exists "leave_documents_hr_delete" on storage.objects;
create policy "leave_documents_hr_delete" on storage.objects
for delete to authenticated
using (bucket_id='leave-documents' and public.is_hr_admin());
