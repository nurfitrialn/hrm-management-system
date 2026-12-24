import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const schedules = readFileSync(new URL("../components/shift-schedule.tsx", import.meta.url), "utf8");
const attendance = readFileSync(new URL("../components/attendance-daily.tsx", import.meta.url), "utf8");

test("Plant 1 schedule generation selects the active PLANT1 shift instead of the generic shift selector", () => {
  const start = schedules.indexOf("async function generateSchedule");
  const end = schedules.indexOf("async function applyNonShiftSchedule", start);
  const fn = schedules.slice(start, end);
  assert.match(fn, /const plantOneMode=scheduleMode==="PLANT1"/);
  assert.match(fn, /shifts\.find\(s=>s\.shift_code==="PLANT1"&&s\.is_active\)/);
  assert.match(fn, /effectiveShiftId/);
  assert.match(fn, /const employeeShift=plantOneMode\?effectiveShift/);
  assert.match(fn, /const expectedShiftId=expectedStatus==="SCHEDULED"\?\(employeeShift\?\.id\|\|null\):null/);
  assert.match(fn, /shift_id:status==="SCHEDULED"\?row\.expectedShiftId:null/);
});

test("Plant 1 schedule generation refuses an invalid or missing PLANT1 master shift", () => {
  const start = schedules.indexOf("async function generateSchedule");
  const end = schedules.indexOf("async function applyNonShiftSchedule", start);
  const fn = schedules.slice(start, end);
  assert.match(fn, /Shift PLANT1 belum tersedia atau tidak aktif/);
  assert.match(fn, /effectiveShift\.shift_code!=="PLANT1"/);
  assert.match(fn, /effectiveShift\.start_time\)\.slice\(0,5\)!=="08:00"/);
  assert.match(fn, /effectiveShift\.end_time\)\.slice\(0,5\)!=="17:00"/);
  assert.match(fn, /Shift NS5\/NS6 tidak dapat digunakan/);
});

test("Plant 1 batch pattern remains explicit and Plant 2 generic shift selection remains intact", () => {
  const start = schedules.indexOf("async function generateSchedule");
  const end = schedules.indexOf("async function applyNonShiftSchedule", start);
  const fn = schedules.slice(start, end);
  assert.match(fn, /schedule_pattern:scheduleMode==="PLANT1"\?"PLANT1"/);
  assert.match(fn, /:scheduleShift/);
  assert.match(schedules, /const nonShift=shifts\.find\(s=>s\.shift_code===nonShiftCode&&s\.is_active\)/);
});

test("historical Plant 1 shift anomaly audit is read-only and limited to the selected batch employees/date range", () => {
  const start = schedules.indexOf("async function openBatchDetail");
  const end = schedules.indexOf("async function cancelBatch", start);
  const fn = schedules.slice(start, end);
  assert.match(fn, /batchEmployeeIds/);
  assert.match(fn, /\.in\("employee_id",batchEmployeeIds\)/);
  assert.match(fn, /\.gte\("work_date",batch\.start_date\)/);
  assert.match(fn, /\.lte\("work_date",batch\.end_date\)/);
  assert.match(fn, /placement\.includes\("plant 1"\).*shift\.shift_code!=="PLANT1"/s);
  assert.match(fn, /setBatchPlantOneShiftAnomalies/);
  assert.doesNotMatch(fn, /\.update\(/);
  assert.doesNotMatch(fn, /\.delete\(/);
});

test("historical Plant 1 anomalies are visibly reported without relabeling the actual shift", () => {
  assert.ok(schedules.includes("Audit Anomali Shift Plant 1"));
  assert.ok(schedules.includes("row.employees?.npk||\"—\""));
  assert.ok(schedules.includes("row.employees?.full_name||\"—\""));
  assert.ok(schedules.includes("tidak ada jadwal historis yang diubah otomatis"));
  assert.ok(schedules.includes("Array.isArray(row.shifts)?row.shifts[0]:row.shifts"));
  assert.ok(schedules.includes("?.shift_code||\"Tidak diketahui\""));
});

test("manual Plant 1 attendance remains guarded by the actual PLANT1 shift master", () => {
  assert.match(attendance, /shiftCode==="PLANT1"/);
  assert.match(attendance, /scheduledStart==="08:00"/);
  assert.match(attendance, /scheduledEnd==="17:00"/);
});
