-- Fixed Plant 1 schedule. Manual attendance and manual overtime remain HRD-controlled.
insert into public.shifts
  (shift_code,shift_name,start_time,end_time,break_minutes,is_overnight,is_active)
values
  ('PLANT1','Plant 1 - Shift Tetap','08:00','17:00',60,false,true)
on conflict (shift_code) do update
set shift_name=excluded.shift_name,start_time=excluded.start_time,
    end_time=excluded.end_time,break_minutes=excluded.break_minutes,
    is_overnight=false,is_active=true;


-- HRD decision for Plant 1 days without a manual attendance record.
create table if not exists public.plant1_absence_decisions (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  work_date date not null,
  decision text not null default 'PENDING_HRD'
    check (decision in ('PENDING_HRD','APPROVED_OFF','UNPAID_ABSENCE','PAID_ABSENCE')),
  note text,
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(employee_id, work_date)
);

alter table public.plant1_absence_decisions enable row level security;

drop policy if exists "HRD manage Plant 1 absence decisions" on public.plant1_absence_decisions;
create policy "HRD manage Plant 1 absence decisions"
on public.plant1_absence_decisions
for all
to authenticated
using (
  exists (
    select 1 from public.user_profiles p
    where p.id = auth.uid()
      and p.is_active = true
      and p.role in ('SUPER_ADMIN','HRD')
  )
)
with check (
  exists (
    select 1 from public.user_profiles p
    where p.id = auth.uid()
      and p.is_active = true
      and p.role in ('SUPER_ADMIN','HRD')
  )
);

create index if not exists idx_plant1_absence_decisions_work_date
  on public.plant1_absence_decisions(work_date);
create index if not exists idx_plant1_absence_decisions_employee
  on public.plant1_absence_decisions(employee_id, work_date);
