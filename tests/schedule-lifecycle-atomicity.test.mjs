import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const planner = readFileSync(new URL("../components/shift-schedule.tsx", import.meta.url), "utf8");
const dayOff = readFileSync(new URL("../components/day-off-management.tsx", import.meta.url), "utf8");
const migration = readFileSync(new URL("../supabase/migrations/102_atomic_schedule_lifecycle.sql", import.meta.url), "utf8");

test("all Planner schedule writes use the shared atomic lifecycle RPC", () => {
  assert.doesNotMatch(planner, /\.from\("work_schedules"\)\.(insert|update|delete|upsert)\(/);
  assert.match(planner, /rpc\("apply_work_schedule_batch_changes"/);
  assert.match(planner, /rpc\("delete_legacy_work_schedule_safely"/);
  assert.match(planner, /rpc\("revise_work_schedule_batch"/);
});

test("manual day-off creation, bulk deletion, and fingerprint approval use atomic RPCs", () => {
  assert.doesNotMatch(dayOff, /\.from\("work_schedules"\)\.(insert|update|delete|upsert)\(/);
  assert.match(dayOff, /rpc\("apply_work_schedule_batch_changes"/);
  assert.match(dayOff, /rpc\("delete_legacy_work_schedules_safely"/);
  assert.match(dayOff, /rpc\("review_fingerprint_off_days"/);
});

test("schedule reads are paginated so periods above Supabase default page size remain complete", () => {
  assert.match(planner, /async function fetchPagedRows/);
  assert.match(planner, /fetchPagedRows\(\(from,to\)=>db\.from\("work_schedules"\)/);
  assert.match(dayOff, /async function fetchPagedRows/);
  assert.match(dayOff, /fetchPagedRows\(\(start,end\)=>db\.from\("work_schedules"\)/);
});

test("database enforces immutable batch ownership and records recovery/update events", () => {
  assert.match(migration, /guard_work_schedule_batch_origin/);
  assert.match(migration, /Batch asal jadwal tidak boleh dipindahkan/);
  assert.match(migration, /'RECOVERED'/);
  assert.match(migration, /capture_work_schedule_batch_event/);
  assert.match(migration, /work_schedule_batch_items_reference_unique/);
});

test("batch creation and schedule changes are committed in one database transaction", () => {
  const start = migration.indexOf("create or replace function public.apply_work_schedule_batch_changes");
  const end = migration.indexOf("revoke all on function public.apply_work_schedule_batch_changes", start);
  const rpc = migration.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(rpc, /insert into public\.work_schedule_batches/);
  assert.match(rpc, /insert into public\.work_schedules/);
  assert.match(rpc, /update public\.work_schedules/);
  assert.match(rpc, /for update/);
  assert.match(rpc, /employee_id \+ work_date|employee_id\|work_date/i);
  assert.match(rpc, /payroll/);
  assert.match(rpc, /overtime_records/);
});

test("a batch reference search can find employees outside the selected batch's existing employee list", () => {
  assert.match(planner, /searchCrossBatchScheduleReferences/);
  assert.match(planner, /ilike\("npk"/);
  assert.match(planner, /ilike\("full_name"/);
  assert.match(planner, /reference_existing_work_schedules_to_batch/);
});

test("schedule revision history supports repeated updates without transferring origin batch", () => {
  assert.match(migration, /drop constraint if exists work_schedule_batch_items_batch_schedule_unique/);
  assert.match(migration, /action in \('CREATED','UPDATED','REFERENCED','RECOVERED'\)/);
  assert.match(migration, /p_batch_id::text/);
  assert.match(migration, /history_preserved/);
  assert.match(migration, /origin_batch_preserved/);
});

test("legacy schedule deletion is all-or-nothing and protects operational dependencies", () => {
  const start = migration.indexOf("create or replace function public.delete_legacy_work_schedules_safely");
  const end = migration.indexOf("revoke all on function public.delete_legacy_work_schedules_safely", start);
  const rpc = migration.slice(start, end);
  assert.match(rpc, /work_schedule_batch_items/);
  assert.match(rpc, /attendance_records/);
  assert.match(rpc, /overtime_records/);
  assert.match(rpc, /payroll_details/);
  assert.match(rpc, /for update/);
});
