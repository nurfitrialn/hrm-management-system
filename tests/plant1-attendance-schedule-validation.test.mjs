import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const attendance = readFileSync(new URL("../components/attendance-daily.tsx", import.meta.url), "utf8");
const schedules = readFileSync(new URL("../components/shift-schedule.tsx", import.meta.url), "utf8");
const plantMigration = readFileSync(new URL("../supabase/migrations/067_plant1_work_pattern.sql", import.meta.url), "utf8");

test("Plant 1 manual attendance validates the expected active fixed shift and its hours", () => {
  assert.match(attendance, /shiftCode==="PLANT1"/);
  assert.match(attendance, /scheduledStart==="08:00"/);
  assert.match(attendance, /scheduledEnd==="17:00"/);
  assert.match(attendance, /shift\?\.is_overnight!==true/);
  assert.match(attendance, /Jadwal Plant 1 belum sesuai\. Diperlukan shift PLANT1 pukul 08:00–17:00/);
});

test("Plant 1 shift migration defines the single fixed 08:00–17:00 schedule", () => {
  assert.match(plantMigration, /'PLANT1','Plant 1 - Shift Tetap','08:00','17:00',60,false,true/);
});

test("Plant 1 schedule application repairs existing mismatches, not only missing dates", () => {
  assert.match(schedules, /const updates:any\[\]=\[\]/);
  assert.match(schedules, /updates\.push\(\{\.\.\.current,schedule_status:nextStatus,shift_id:nextShiftId/);
  assert.match(schedules, /for\(const row of updates\)/);
});

test("Plant 1 schedule application protects attendance and approved or paid overtime", () => {
  assert.match(schedules, /from\("attendance_records"\)/);
  assert.match(schedules, /from\("overtime_records"\)/);
  assert.match(schedules, /\["APPROVED","PAID"\]/);
  assert.match(schedules, /if\(protectedByAttendance\)/);
});

test("Plant 1 application preserves existing holidays and does not replace them with a work shift", () => {
  assert.match(schedules, /current\?\.schedule_status==="HOLIDAY"\?"HOLIDAY"/);
  assert.match(schedules, /nextStatus==="SCHEDULED"\?plantShift\.id:null/);
});

test("Plant 1 schedule batch records changes and protected rows separately", () => {
  assert.match(schedules, /schedule_pattern:"PLANT1 \/ 08:00-17:00"/);
  assert.match(schedules, /total_created:inserts\.length\+updates\.length,total_skipped:protectedCount/);
  assert.match(schedules, /jadwal dengan absensi\/lembur APPROVED\/PAID dilindungi/);
});

test("Plant 2 fingerprint draft entry point remains location-gated to Plant 2", () => {
  assert.match(attendance, /locationTab==="PLANT2"/);
  assert.match(attendance, /draft/);
});
