-- Auditable correction of an approved payroll policy's effective date.
-- Only SUPER_ADMIN may correct approved policy dates. The approved snapshot and version remain unchanged.
create table if not exists public.payroll_policy_effective_date_corrections (
  id uuid primary key default gen_random_uuid(),
  policy_version_id uuid not null references public.payroll_calculation_policy_versions(id) on delete restrict,
  policy_section text not null,
  policy_version integer not null,
  old_effective_from date not null,
  new_effective_from date not null,
  reason text not null check (length(btrim(reason)) >= 8),
  previous_policy_snapshot jsonb not null,
  corrected_by uuid not null references auth.users(id) on delete restrict,
  corrected_at timestamptz not null default now()
);

create index if not exists payroll_policy_effective_date_corrections_policy_idx
  on public.payroll_policy_effective_date_corrections(policy_version_id, corrected_at desc);

alter table public.payroll_policy_effective_date_corrections enable row level security;
drop policy if exists payroll_policy_effective_date_corrections_read_staff
  on public.payroll_policy_effective_date_corrections;
create policy payroll_policy_effective_date_corrections_read_staff
  on public.payroll_policy_effective_date_corrections
  for select to authenticated
  using (public.is_payroll_staff());
grant select on public.payroll_policy_effective_date_corrections to authenticated;

create or replace function public.correct_payroll_policy_effective_date(
  p_policy_version_id uuid,
  p_new_effective_from date,
  p_reason text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_policy public.payroll_calculation_policy_versions%rowtype;
  v_user_role text;
  v_user_active boolean;
begin
  select upper(role), is_active
    into v_user_role, v_user_active
  from public.user_profiles
  where id = auth.uid();

  if auth.uid() is null or coalesce(v_user_active, false) is not true or v_user_role <> 'SUPER_ADMIN' then
    raise exception 'Hanya Super Admin aktif yang dapat mengoreksi tanggal efektif kebijakan.';
  end if;

  if p_new_effective_from is null then
    raise exception 'Tanggal efektif baru wajib diisi.';
  end if;
  if p_reason is null or length(btrim(p_reason)) < 8 then
    raise exception 'Alasan koreksi minimal 8 karakter.';
  end if;

  select * into v_policy
  from public.payroll_calculation_policy_versions
  where id = p_policy_version_id
  for update;

  if not found then
    raise exception 'Versi kebijakan tidak ditemukan.';
  end if;
  if v_policy.status <> 'APPROVED' then
    raise exception 'Koreksi tanggal hanya dapat dilakukan pada versi APPROVED.';
  end if;
  if v_policy.effective_from = p_new_effective_from then
    raise exception 'Tanggal efektif baru sama dengan tanggal saat ini.';
  end if;

  insert into public.payroll_policy_effective_date_corrections (
    policy_version_id, policy_section, policy_version,
    old_effective_from, new_effective_from, reason,
    previous_policy_snapshot, corrected_by
  ) values (
    v_policy.id, v_policy.policy_section, v_policy.version,
    v_policy.effective_from, p_new_effective_from, btrim(p_reason),
    to_jsonb(v_policy), auth.uid()
  );

  update public.payroll_calculation_policy_versions
  set effective_from = p_new_effective_from
  where id = v_policy.id;

  return jsonb_build_object(
    'success', true,
    'policy_version_id', v_policy.id,
    'policy_section', v_policy.policy_section,
    'version', v_policy.version,
    'old_effective_from', v_policy.effective_from,
    'new_effective_from', p_new_effective_from
  );
end;
$$;

revoke all on function public.correct_payroll_policy_effective_date(uuid, date, text) from public;
grant execute on function public.correct_payroll_policy_effective_date(uuid, date, text) to authenticated;

comment on table public.payroll_policy_effective_date_corrections is
  'Immutable audit history for Super Admin corrections to approved payroll policy effective dates.';
