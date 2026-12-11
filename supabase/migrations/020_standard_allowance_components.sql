-- Standard allowance components requested for PT APP payroll.
insert into public.salary_components (code,name,component_type,calculation_method,is_taxable,is_active)
values
  ('TUNJ_JABATAN','Tunjangan Jabatan','EARNING','FIXED',false,true),
  ('TUNJ_TRANSPORT','Tunjangan Transport','EARNING','FIXED',false,true),
  ('TUNJ_MAKAN','Tunjangan Makan','EARNING','FIXED',false,true)
on conflict (code) do update set
  name=excluded.name,
  component_type=excluded.component_type,
  calculation_method=excluded.calculation_method,
  is_active=true;
