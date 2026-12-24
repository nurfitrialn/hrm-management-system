import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const schedules = readFileSync(new URL("../components/shift-schedule.tsx", import.meta.url), "utf8");

test("batch detail first discovers employees from the selected batch within its date range", () => {
  const detail = schedules.slice(schedules.indexOf("async function openBatchDetail"), schedules.indexOf("async function cancelBatch"));
  assert.match(detail, /select\("employee_id"\)/);
  assert.match(detail, /\.eq\("batch_id",batch\.id\)/);
  assert.match(detail, /\.gte\("work_date",batch\.start_date\)/);
  assert.match(detail, /\.lte\("work_date",batch\.end_date\)/);
});

test("batch detail loads all schedules for those employees, not only rows with this batch id", () => {
  const detail = schedules.slice(schedules.indexOf("async function openBatchDetail"), schedules.indexOf("async function cancelBatch"));
  assert.match(detail, /\.in\("employee_id",employeePage\)/);
  assert.match(detail, /\.gte\("work_date",batch\.start_date\)/);
  assert.match(detail, /\.lte\("work_date",batch\.end_date\)/);
  assert.doesNotMatch(detail, /\.eq\("batch_id",batch\.id\)\.order\("work_date"\)/);
});

test("batch detail orders rows by date then employee name and flags duplicate employee dates", () => {
  const detail = schedules.slice(schedules.indexOf("async function openBatchDetail"), schedules.indexOf("async function cancelBatch"));
  assert.match(detail, /String\(a\.work_date\)\.localeCompare\(String\(b\.work_date\)\)/);
  assert.match(detail, /history_duplicate/);
  assert.match(detail, /ANOMALI — DUPLIKAT/);
});

test("batch detail exposes source batch and evidence-based change classification", () => {
  const detail = schedules.slice(schedules.indexOf("async function openBatchDetail"), schedules.indexOf("async function cancelBatch"));
  assert.match(detail, /history_source_batch/);
  assert.match(detail, /history_change_status/);
  assert.match(detail, /Legacy \/ Tidak diketahui/);
  assert.match(schedules, /Sumber Batch/);
  assert.match(schedules, /Status Perubahan/);
});

test("batch detail supports ranges beyond one Supabase page", () => {
  const detail = schedules.slice(schedules.indexOf("async function openBatchDetail"), schedules.indexOf("async function cancelBatch"));
  assert.match(detail, /for\(let offset=0;offset<employeeIds\.length;offset\+=pageSize\)/);
  assert.match(detail, /\.range\(0,9999\)/);
});

test("history continuity change does not mutate attendance, overtime, or payroll rows", () => {
  const detail = schedules.slice(schedules.indexOf("async function openBatchDetail"), schedules.indexOf("async function cancelBatch"));
  assert.doesNotMatch(detail, /from\("(attendance_records|overtime_records|payroll)/);
  assert.doesNotMatch(detail, /\.update\(/);
  assert.doesNotMatch(detail, /\.delete\(/);
});
