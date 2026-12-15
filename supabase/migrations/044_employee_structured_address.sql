-- Add structured address parts to employee master records.
-- Existing address text and all employee rows are preserved.
alter table public.employees
  add column if not exists kelurahan text,
  add column if not exists kecamatan text,
  add column if not exists kabupaten_kota text,
  add column if not exists provinsi text;

notify pgrst, 'reload schema';
