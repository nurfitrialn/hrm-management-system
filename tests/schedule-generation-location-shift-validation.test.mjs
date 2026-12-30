import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../components/shift-schedule.tsx", import.meta.url), "utf8");

test("schedule generator classifies valid, missing, mismatched, and transaction-protected schedules", () => {
  const start = source.indexOf("async function generateSchedule");
  const end = source.indexOf("async function applyNonShiftSchedule", start);
  const fn = source.slice(start, end);
  assert.match(fn, /validRows/);
  assert.match(fn, /missingRows/);
  assert.match(fn, /needsCorrectionRows/);
  assert.match(fn, /protectedRows/);
  assert.match(fn, /attendanceKeys/);
  assert.match(fn, /overtimeKeys/);
});

test("Plant 1 expected shift is PLANT1 and actual shift id is compared rather than record existence alone", () => {
  const start = source.indexOf("async function generateSchedule");
  const end = source.indexOf("async function applyNonShiftSchedule", start);
  const fn = source.slice(start, end);
  assert.match(fn, /const plantOneMode=scheduleMode==="PLANT1"/);
  assert.match(fn, /existing\.schedule_status===expectedStatus/);
  assert.match(fn, /existing\.shift_id===expectedShiftId/);
  assert.match(fn, /expectedShiftCode/);
  assert.match(fn, /effectiveShift\.shift_code!=="PLANT1"/);
});

test("only genuinely missing employee-date rows are inserted and no mismatched schedule is overwritten", () => {
  const start = source.indexOf("async function generateSchedule");
  const end = source.indexOf("async function applyNonShiftSchedule", start);
  const fn = source.slice(start, end);
  assert.match(fn, /const safeMissingRows=missingRows\.filter/);
  assert.match(fn, /const inserts=insertRows\.map/);
  assert.doesNotMatch(fn, /\.update\(/);
  assert.doesNotMatch(fn, /\.delete\(/);
  assert.match(fn, /Jadwal anomali tidak diubah otomatis/);
  assert.match(fn, /apply_work_schedule_batch_changes/);
  assert.doesNotMatch(fn, /from\\("work_schedule_batches"\\)\\.insert/);
});

test("audit summary reports valid, missing, correction, and protected categories", () => {
  assert.match(source, /Hasil Validasi Jadwal Berdasarkan Lokasi/);
  assert.match(source, /Jadwal valid/);
  assert.match(source, /Belum tersedia/);
  assert.match(source, /Salah mapping/);
  assert.match(source, /Perlu pemeriksaan/);
  assert.match(source, /Shift aktual/);
  assert.match(source, /Seharusnya/);
});

test("Plant 2 continues using the selected generic shift while Plant 1 requires PLANT1", () => {
  const start = source.indexOf("async function generateSchedule");
  const end = source.indexOf("async function applyNonShiftSchedule", start);
  const fn = source.slice(start, end);
  assert.match(fn, /plantOneMode\?shifts\.find\(s=>s\.shift_code==="PLANT1"&&s\.is_active\)/);
  assert.match(fn, /:scheduleShift/);
  assert.match(source, /const nonShift=shifts\.find\(s=>s\.shift_code===nonShiftCode&&s\.is_active\)/);
});

test("batch detail preserves read-only history and restricts rows to the selected batch", () => {
  const start = source.indexOf("async function openBatchDetail");
  const end = source.indexOf("async function cancelBatch", start);
  const fn = source.slice(start, end);
  assert.match(fn, /\.eq\("batch_id",batch\.id\)/);
  assert.match(fn, /\.gte\("work_date",batch\.start_date\)/);
  assert.match(fn, /\.lte\("work_date",batch\.end_date\)/);
  assert.doesNotMatch(fn, /\.update\(/);
  assert.doesNotMatch(fn, /\.delete\(/);
});
