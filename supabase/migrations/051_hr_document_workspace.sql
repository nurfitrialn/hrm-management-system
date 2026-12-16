-- HR document workspace: private metadata and private file storage.
-- Access is restricted to active HR administrators.

create table if not exists public.hr_documents (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  category text not null default 'Umum',
  file_path text not null unique,
  file_name text not null,
  mime_type text not null default 'text/html',
  file_size bigint not null default 0 check (file_size >= 0),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists hr_documents_updated_at_idx
  on public.hr_documents (updated_at desc);

alter table public.hr_documents enable row level security;

drop policy if exists hr_documents_select_hr on public.hr_documents;
create policy hr_documents_select_hr
on public.hr_documents for select to authenticated
using (public.is_hr_admin());

drop policy if exists hr_documents_insert_hr on public.hr_documents;
create policy hr_documents_insert_hr
on public.hr_documents for insert to authenticated
with check (public.is_hr_admin() and created_by = auth.uid());

drop policy if exists hr_documents_update_hr on public.hr_documents;
create policy hr_documents_update_hr
on public.hr_documents for update to authenticated
using (public.is_hr_admin())
with check (public.is_hr_admin() and created_by = auth.uid());

drop policy if exists hr_documents_delete_hr on public.hr_documents;
create policy hr_documents_delete_hr
on public.hr_documents for delete to authenticated
using (public.is_hr_admin());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'hr-documents',
  'hr-documents',
  false,
  20971520,
  array['text/html','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/pdf','text/plain']
)
on conflict (id) do update set
  public = false,
  file_size_limit = 20971520,
  allowed_mime_types = array['text/html','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/pdf','text/plain'];

drop policy if exists hr_documents_storage_read on storage.objects;
create policy hr_documents_storage_read
on storage.objects for select to authenticated
using (bucket_id = 'hr-documents' and public.is_hr_admin());

drop policy if exists hr_documents_storage_insert on storage.objects;
create policy hr_documents_storage_insert
on storage.objects for insert to authenticated
with check (
  bucket_id = 'hr-documents'
  and public.is_hr_admin()
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists hr_documents_storage_update on storage.objects;
create policy hr_documents_storage_update
on storage.objects for update to authenticated
using (
  bucket_id = 'hr-documents'
  and public.is_hr_admin()
  and (storage.foldername(name))[1] = auth.uid()::text
)
with check (
  bucket_id = 'hr-documents'
  and public.is_hr_admin()
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists hr_documents_storage_delete on storage.objects;
create policy hr_documents_storage_delete
on storage.objects for delete to authenticated
using (
  bucket_id = 'hr-documents'
  and public.is_hr_admin()
  and (storage.foldername(name))[1] = auth.uid()::text
);

grant select, insert, update, delete on public.hr_documents to authenticated;
