-- HRD decisions for Plant 1 dates with no attendance record.
create table if not exists public.plant1_absence_decisions (
 id uuid primary key default gen_random_uuid(),
 employee_id uuid not null references public.employees(id) on delete cascade,
 work_date date not null,
 decision text not null default 'PENDING_HRD'
  check (decision in ('PENDING_HRD','APPROVED_OFF','UNPAID_ABSENCE','PAID_ABSENCE')),
 note text,
 decided_by uuid references public.user_profiles(id),
 decided_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(employee_id,work_date)
);
alter table public.plant1_absence_decisions enable row level security;
grant select,insert,update,delete on public.plant1_absence_decisions to authenticated;
drop policy if exists "plant1_absence_decisions_hr" on public.plant1_absence_decisions;
create policy "plant1_absence_decisions_hr" on public.plant1_absence_decisions
for all to authenticated using (public.is_hr_admin()) with check (public.is_hr_admin());
