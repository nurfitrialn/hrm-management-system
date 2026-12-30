import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const schedules = readFileSync(new URL("../components/shift-schedule.tsx", import.meta.url), "utf8");
const migration = readFileSync(new URL("../supabase/migrations/101_work_schedule_batch_membership_history.sql", import.meta.url), "utf8");
const lifecycle = readFileSync(new URL("../supabase/migrations/102_atomic_schedule_lifecycle.sql", import.meta.url), "utf8");

test("Planner loads source batch id with every schedule row", () => {
  const load = schedules.slice(schedules.indexOf("async function loadScheduleData"), schedules.indexOf("useEffect(()=>{void loadScheduleData"));
  assert.match(load, /select\("id,employee_id,shift_id,work_date,schedule_status,batch_id,notes"\)/);
});

test("batch detail reads immutable membership events and origin-owned rows", () => {
  const detail = schedules.slice(schedules.indexOf("async function openBatchDetail"), schedules.indexOf("async function cancelBatch"));
  assert.match(detail, /get_work_schedule_batch_history/);
  assert.match(detail, /\.eq\("batch_id",batch\.id\)/);
  assert.match(detail, /history_source_batch/);
  assert.match(detail, /history_action/);
  assert.match(detail, /BELUM TERTAUT/);
});

test("referenced and legacy rows remain read-only in selected batch detail", () => {
  assert.match(schedules, /showBatchEditor&&row\.batch_id===selectedBatch\.id/);
  const save = schedules.slice(schedules.indexOf("async function saveBatchRevision"), schedules.indexOf("const filteredScheduleBatches"));
  assert.match(save, /batchDetailRows\.filter\(\(row:any\)=>row\.batch_id===selectedBatch\.id\)/);
  assert.match(save, /edits\.length!==Object\.keys\(batchEditRows\)\.length/);
});

test("manual planner changes use atomic RPC and do not rewrite original batch_id", () => {
  const save = schedules.slice(schedules.indexOf("async function saveScheduleChanges"), schedules.indexOf("async function deleteScheduleCell"));
  assert.match(save, /apply_work_schedule_batch_changes/);
  assert.doesNotMatch(save, /\.update\(\{[\s\S]*batch_id/);
  assert.match(migration, /create or replace function public\.save_manual_work_schedule_batch/);
  assert.match(migration, /insert into public\.work_schedule_batch_items/);
});

test("membership references preserve schedule ownership and append-only history", () => {
  assert.match(migration, /work_schedule_batch_items/);
  assert.match(migration, /unique \(batch_id, work_schedule_id\)/);
  assert.match(lifecycle, /ownership_preserved/);
  assert.match(lifecycle, /Batch asal jadwal tidak boleh dipindahkan/);
  assert.match(migration, /create or replace function public\.reference_existing_work_schedules_to_batch/);
  assert.match(migration, /create or replace function public\.get_work_schedule_batch_history/);
  assert.doesNotMatch(migration, /grant\s+(update|delete).*work_schedule_batch_items/i);
});

test("batch detail remains read-only and does not mutate operational transactions", () => {
  const detail = schedules.slice(schedules.indexOf("async function openBatchDetail"), schedules.indexOf("async function cancelBatch"));
  assert.doesNotMatch(detail, /from\("(attendance_records|overtime_records|payroll)/);
  assert.doesNotMatch(detail, /\.update\(/);
  assert.doesNotMatch(detail, /\.delete\(/);
});
