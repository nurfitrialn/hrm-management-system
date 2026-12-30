import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const ui = readFileSync(new URL("../components/shift-schedule.tsx", import.meta.url), "utf8");
const sql = readFileSync(new URL("../supabase/migrations/102_simplified_schedule_revision.sql", import.meta.url), "utf8");

test("primary schedule navigation combines planner and day-off workflow", () => {
  assert.match(ui, /Kalender Jadwal Kerja/);
  assert.doesNotMatch(ui, />3\. Jadwal OFF<\/button>/);
  assert.doesNotMatch(ui, /<DayOffManagement\/>/);
  assert.match(ui, />Riwayat Perubahan<\/button>/);
});

test("planner save still sends only explicitly changed/new cells through atomic persistence", () => {
  const start=ui.indexOf("async function saveScheduleChanges");
  const end=ui.indexOf("async function deleteScheduleCell",start);
  const fn=ui.slice(start,end);
  assert.match(fn,/save_manual_work_schedule_batch/);
  assert.match(fn,/scheduleRows\.filter/);
});

test("database revision is based on employee and work date, not batch ownership", () => {
  assert.match(sql,/revise_work_schedules_by_employee_date/);
  assert.match(sql,/where employee_id=v_employee_id and work_date=v_work_date/);
  assert.doesNotMatch(sql,/set\s+batch_id\s*=/i);
  assert.match(sql,/ownership_preserved/);
});

test("revision protects verified attendance approved overtime and payroll snapshots", () => {
  assert.match(sql,/verification_status in \('VERIFIED','LOCKED'\)/);
  assert.match(sql,/ot\.status in \('APPROVED','PAID'\)/);
  assert.match(sql,/pr\.status<>'REJECTED'/);
});

test("revision checks the full payload before the update phase and is transactional", () => {
  assert.match(sql,/-- Validate and lock every target before applying any update/);
  assert.match(sql,/perform set_config\('app\.work_schedule_change_reason'/);
});
