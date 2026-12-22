-- Migration 080: make work-schedule batch access permanent.
-- Table privileges allow the authenticated Supabase client to reach Postgres;
-- RLS remains the authorization boundary and limits schedule management to HR admins.

grant usage on schema public to authenticated;

-- work_schedules is the source of truth. Keep CRUD available at the SQL privilege
-- layer while the existing HR-admin RLS policies enforce SUPER_ADMIN / HRD access.
grant select, insert, update, delete on table public.work_schedules to authenticated;
alter table public.work_schedules enable row level security;

drop policy if exists schedules_read_scoped on public.work_schedules;
create policy schedules_read_scoped
  on public.work_schedules
  for select to authenticated
  using (public.is_hr_admin());

drop policy if exists schedules_manage_hr on public.work_schedules;
create policy schedules_manage_hr
  on public.work_schedules
  for all to authenticated
  using (public.is_hr_admin())
  with check (public.is_hr_admin());

-- Batch history is visible and maintainable only by HR admins.
grant select, insert, update on table public.work_schedule_batches to authenticated;
alter table public.work_schedule_batches enable row level security;

drop policy if exists work_schedule_batches_hr_select on public.work_schedule_batches;
create policy work_schedule_batches_hr_select
  on public.work_schedule_batches
  for select to authenticated
  using (public.is_hr_admin());

drop policy if exists work_schedule_batches_hr_insert on public.work_schedule_batches;
create policy work_schedule_batches_hr_insert
  on public.work_schedule_batches
  for insert to authenticated
  with check (public.is_hr_admin());

drop policy if exists work_schedule_batches_hr_update on public.work_schedule_batches;
create policy work_schedule_batches_hr_update
  on public.work_schedule_batches
  for update to authenticated
  using (public.is_hr_admin())
  with check (public.is_hr_admin());

-- The audit table is introduced by the Dynamic Work Schedule audit migration.
-- Guard this grant so this migration remains safe if that migration is deployed later.
do $$
begin
  if to_regclass('public.work_schedule_audit_logs') is not null then
    execute 'grant select, insert on table public.work_schedule_audit_logs to authenticated';
  end if;
end;
$$;

-- No DELETE privilege is granted on work_schedule_batches: cancellation/update
-- preserves the historical batch record instead of physically deleting it.
