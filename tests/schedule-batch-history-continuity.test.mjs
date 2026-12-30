import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const schedules = readFileSync(new URL("../components/shift-schedule.tsx", import.meta.url), "utf8");

test("batch detail loads only schedule records linked to the selected batch", () => {
  const detail = schedules.slice(schedules.indexOf("async function openBatchDetail"), schedules.indexOf("async function cancelBatch"));
  assert.match(detail, /select\("id,batch_id,employee_id,work_date,schedule_status/);
  assert.match(detail, /\.eq\("batch_id",batch\.id\)/);
  assert.match(detail, /\.gte\("work_date",batch\.start_date\)/);
  assert.match(detail, /\.lte\("work_date",batch\.end_date\)/);
  assert.match(detail, /history_source_batch:"Batch ini"/);
});

test("batch detail does not mix rows from other batches or legacy schedules", () => {
  const detail = schedules.slice(schedules.indexOf("async function openBatchDetail"), schedules.indexOf("async function cancelBatch"));
  assert.doesNotMatch(detail, /\.in\("employee_id",employeePage\)/);
  // The separate Plant 1 anomaly check may inspect the same employees across the date range;
  // batch history itself must remain sourced exclusively from linkedRows.
  assert.match(detail, /\.in\("employee_id",batchEmployeeIds\)/);
  assert.match(detail, /const sortedRows=\(linkedRows\|\|\[\]\)/);
  assert.match(detail, /const linkedCount=sortedRows\.length/);
  assert.match(detail, /const expectedCount=Number\(batch\.total_created\|\|0\)/);
  assert.match(detail, /Ketidaksesuaian data batch/);
});

test("batch detail orders linked rows by date then employee name and flags duplicate employee dates", () => {
  const detail = schedules.slice(schedules.indexOf("async function openBatchDetail"), schedules.indexOf("async function cancelBatch"));
  assert.match(detail, /String\(a\.work_date\)\.localeCompare\(String\(b\.work_date\)\)/);
  assert.match(detail, /history_duplicate/);
  assert.match(detail, /ANOMALI — DUPLIKAT/);
});

test("batch detail classifies linked records and retains protected status", () => {
  const detail = schedules.slice(schedules.indexOf("async function openBatchDetail"), schedules.indexOf("async function cancelBatch"));
  assert.match(detail, /history_source_batch:"Batch ini"/);
  assert.match(detail, /history_change_status/);
  assert.match(detail, /TERKAIT BATCH INI/);
  assert.match(detail, /TERLINDUNGI/);
  assert.match(schedules, /Sumber Batch/);
  assert.match(schedules, /Status Perubahan/);
});

test("batch detail loads linked schedule rows with a bounded range", () => {
  const detail = schedules.slice(schedules.indexOf("async function openBatchDetail"), schedules.indexOf("async function cancelBatch"));
  assert.match(detail, /\.range\(0,9999\)/);
});

test("manual batch save verifies persisted links and reports inserts versus updates", () => {
  const save = schedules.slice(schedules.indexOf("async function saveScheduleChanges"), schedules.indexOf("async function deleteScheduleCell"));
  assert.match(save, /inserts\.length/);
  assert.match(save, /updates\.length/);
  assert.match(save, /select\("id",\{count:"exact",head:true\}\)/);
  assert.match(save, /Number\(linkedCount\|\|0\)!==changedRows\.length/);
  assert.match(save, /Slot kalender yang tidak diubah tidak dimasukkan ke batch/);
});

test("history continuity change does not mutate attendance, overtime, or payroll rows in batch detail", () => {
  const detail = schedules.slice(schedules.indexOf("async function openBatchDetail"), schedules.indexOf("async function cancelBatch"));
  assert.doesNotMatch(detail, /from\("(attendance_records|overtime_records|payroll)/);
  assert.doesNotMatch(detail, /\.update\(/);
  assert.doesNotMatch(detail, /\.delete\(/);
});
