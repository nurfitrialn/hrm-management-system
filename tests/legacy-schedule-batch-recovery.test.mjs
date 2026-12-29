import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const migration = fs.readFileSync("supabase/migrations/099_reusable_legacy_schedule_batch_recovery.sql", "utf8");
const component = fs.readFileSync("components/shift-schedule.tsx", "utf8");

test("legacy schedule recovery is scoped by a selectable date range and optional department/location", () => {
  assert.match(migration, /preview_legacy_schedule_batch_recovery/);
  assert.match(migration, /p_start_date date/);
  assert.match(migration, /p_end_date date/);
  assert.match(migration, /p_department_id uuid default null/);
  assert.match(migration, /p_location_label text default null/);
  assert.match(component, /Preview Jadwal Tanpa Batch/);
  assert.match(component, /Semua Departemen/);
  assert.match(component, /Semua Lokasi/);
});

test("recovery only links existing orphan schedules and does not rewrite schedule values", () => {
  const executeFunction = migration.slice(migration.indexOf("create or replace function public.recover_legacy_schedule_batch_history"));
  assert.match(executeFunction, /ws\.batch_id is null/);
  assert.match(executeFunction, /set batch_id = v_batch_id/);
  assert.doesNotMatch(executeFunction, /set\s+schedule_status\s*=/i);
  assert.doesNotMatch(executeFunction, /set\s+shift_id\s*=/i);
  assert.doesNotMatch(executeFunction, /delete\s+from\s+public\.work_schedules/i);
});

test("recovery is admin-only, requires explicit confirmation, and is atomic within one RPC", () => {
  assert.match(migration, /if not public\.is_hr_admin\(\) then/);
  assert.match(migration, /if not p_confirm then/);
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(migration, /grant execute on function public\.recover_legacy_schedule_batch_history/);
  assert.match(component, /p_confirm:true/);
  assert.match(component, /p_employee_ids:recoverySelectedEmployees/);
  assert.match(component, /Pulihkan .* Karyawan Terpilih/);
});

test("recovery is reusable and does not hard-code the initial 14-employee incident", () => {
  assert.doesNotMatch(migration, /P092431|P082358|14 karyawan|2026-12-23/);
  assert.doesNotMatch(component, /P092431|P082358|14 karyawan|2026-12-23/);
});
