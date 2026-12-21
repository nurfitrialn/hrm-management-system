-- PR 1: Dynamic Work Schedule audit trail.
-- Keep work_schedules as the single source of truth. Existing schedule statuses
-- (SCHEDULED, DAY_OFF, HOLIDAY) remain unchanged for compatibility with attendance,
-- fingerprint, overtime and payroll consumers.

create table if not exists public.work_schedule_audit_logs (
  id uuid primary key default gen_random_uuid(),
  work_schedule_id uuid,
  employee_id uuid not null references public.employees(id) on delete restrict,
  work_date date not null,
  action text not null check (action in ('INSERT', 'UPDATE', 'DELETE')),
  old_values jsonb,
  new_values jsonb,
  changed_by uuid references public.user_profiles(id) on delete set null,
  changed_at timestamptz not null default now(),
  change_reason text
);

create index if not exists idx_work_schedule_audit_employee_date
  on public.work_schedule_audit_logs(employee_id, work_date, changed_at desc);

create index if not exists idx_work_schedule_audit_schedule
  on public.work_schedule_audit_logs(work_schedule_id, changed_at desc);

alter table public.work_schedule_audit_logs enable row level security;

drop policy if exists work_schedule_audit_hr_read on public.work_schedule_audit_logs;
create policy work_schedule_audit_hr_read
  on public.work_schedule_audit_logs
  for select to authenticated
  using (public.is_hr_admin());

drop policy if exists work_schedule_audit_hr_insert on public.work_schedule_audit_logs;
create policy work_schedule_audit_hr_insert
  on public.work_schedule_audit_logs
  for insert to authenticated
  with check (public.is_hr_admin());

create or replace function public.log_work_schedule_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_old jsonb;
  v_new jsonb;
  v_employee_id uuid;
  v_work_date date;
  v_schedule_id uuid;
begin
  if tg_op = 'INSERT' then
    v_new := to_jsonb(new);
    v_employee_id := new.employee_id;
    v_work_date := new.work_date;
    v_schedule_id := new.id;
  elsif tg_op = 'UPDATE' then
    v_old := to_jsonb(old);
    v_new := to_jsonb(new);
    v_employee_id := new.employee_id;
    v_work_date := new.work_date;
    v_schedule_id := new.id;
    if v_old = v_new then
      return new;
    end if;
  else
    v_old := to_jsonb(old);
    v_employee_id := old.employee_id;
    v_work_date := old.work_date;
    v_schedule_id := old.id;
  end if;

  insert into public.work_schedule_audit_logs (
    work_schedule_id, employee_id, work_date, action,
    old_values, new_values, changed_by, change_reason
  ) values (
    v_schedule_id, v_employee_id, v_work_date, tg_op,
    v_old, v_new, v_actor,
    case
      when tg_op = 'INSERT' then 'Jadwal dibuat melalui modul Jadwal Kerja'
      when tg_op = 'UPDATE' then 'Jadwal diperbarui melalui modul Jadwal Kerja'
      else 'Jadwal dihapus melalui modul Jadwal Kerja'
    end
  );

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_work_schedule_audit on public.work_schedules;
create trigger trg_work_schedule_audit
after insert or update or delete on public.work_schedules
for each row execute function public.log_work_schedule_change();

revoke all on function public.log_work_schedule_change() from public;
