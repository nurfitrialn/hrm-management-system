import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const attendance = readFileSync(new URL("../components/attendance-daily.tsx", import.meta.url), "utf8");
const schedules = readFileSync(new URL("../components/shift-schedule.tsx", import.meta.url), "utf8");
const migration = readFileSync(new URL("../supabase/migrations/088_atomic_attendance_draft_batch.sql", import.meta.url), "utf8").toLowerCase();

test("fingerprint draft uses the selected Plant 1 or Plant 2 location, not a hard-coded Plant 2", () => {
  assert.match(attendance, /const expectedPlacement=locationTab==="PLANT1"\?isPlantOne:isPlantTwo/);
  assert.doesNotMatch(attendance, /if\(!placement\.includes\("plant 2"\)\)continue/);
});

test("cancelled schedule batches are excluded during draft preparation", () => {
  assert.match(attendance, /linkedBatch\?\.status==="CANCELLED"/);
  assert.match(attendance, /kandidat tidak disimpan/);
});

test("manual attendance and HRD verification reject cancelled schedule batches", () => {
  assert.match(attendance, /Jadwal berasal dari batch .* yang dibatalkan/);
  assert.match(attendance, /Batch jadwal .* sudah CANCELLED/);
});

test("fingerprint drafts are saved through one atomic database RPC", () => {
  assert.match(attendance, /rpc\("save_attendance_draft_batch",\{p_rows:payload\}\)/);
  assert.doesNotMatch(attendance, /if\(inserts\.length\).*attendance_records/s);
});

test("empty schedule generation does not create an empty operational batch", () => {
  const generator = schedules.slice(schedules.indexOf("async function generateSchedule"), schedules.indexOf("async function applyNonShiftSchedule"));
  assert.match(generator, /if\\(!insertRows\\.length\\)/);
  assert.match(generator, /Tidak ada batch baru dibuat/);
  assert.match(generator, /apply_work_schedule_batch_changes/);
  assert.doesNotMatch(generator, /from\\("work_schedule_batches"\\)\\.insert/);
});

test("atomic database function validates all candidates before any mutation", () => {
  const validationStart = migration.indexOf("-- validate every row");
  const validationEnd = migration.indexOf("-- validation completed");
  const insertStart = migration.indexOf("insert into public.attendance_records");
  assert.ok(validationStart >= 0 && validationEnd > validationStart && insertStart > validationEnd);
  assert.match(migration, /for update/);
  assert.match(migration, /batch_status='cancelled'/);
  assert.match(migration, /verification_status='unverified'/);
  assert.match(migration, /attendance_late_exemptions/);
  assert.match(migration, /audit_logs/);
});
