import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../components/overtime-management.tsx", import.meta.url), "utf8");

test("submitted holiday schedules are excluded from fingerprint candidate rows", () => {
  assert.match(source, /if\(savedHolidayScheduleIds\.has\(schedule\.id\)\)continue/);
});

test("submitted holiday candidates remain in overtime records and raw fingerprint logs for audit", () => {
  assert.match(source, /from\("overtime_records"\)/);
  assert.match(source, /from\("attendance_raw_logs"\)/);
  assert.match(source, /source_work_schedule_id:row\.source_work_schedule_id/);
});
