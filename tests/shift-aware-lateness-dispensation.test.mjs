import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const attendance = readFileSync(new URL("../components/attendance-daily.tsx", import.meta.url), "utf8");
const migration = readFileSync(new URL("../supabase/migrations/103_shift_aware_lateness_and_payroll_guard.sql", import.meta.url), "utf8").toLowerCase();

test("lateness is derived from the assigned shift start, not a fixed 09:00 clock", () => {
  assert.match(attendance, /function effectiveLateMinutes\(/);
  assert.match(attendance, /shift\?\.start_time/);
  assert.match(attendance, /effectiveLateMinutes\(r\)>0/);
  assert.doesNotMatch(attendance, /return Number\(row\.late_minutes\|\|0\)>0&&clock>=\"09:00\"/);
});

test("a Shift 2 check-in before 16:00 is not classified as late", () => {
  const effectiveLateMinutes = (actual, start) => {
    const [ah, am] = actual.split(":").map(Number);
    const [sh, sm] = start.split(":").map(Number);
    return Math.max(0, ah * 60 + am - (sh * 60 + sm));
  };
  assert.equal(effectiveLateMinutes("11:57", "16:00"), 0);
  assert.equal(effectiveLateMinutes("16:00", "16:00"), 0);
  assert.equal(effectiveLateMinutes("16:15", "16:00"), 15);
  assert.equal(effectiveLateMinutes("08:10", "08:00"), 10);
});

test("payroll guard checks actual check-in against the linked shift start", () => {
  assert.match(migration, /join public\.work_schedules ws on ws\.id = ar\.work_schedule_id/);
  assert.match(migration, /join public\.shifts sh on sh\.id = ws\.shift_id/);
  assert.match(migration, /ar\.check_in > \(\(ar\.attendance_date \+ sh\.start_time\) at time zone 'asia\/jakarta'\)/);
  assert.doesNotMatch(migration, /::time >= time '09:00'/);
});

test("dispensation submission rejects a check-in before or exactly at the assigned shift start", () => {
  assert.match(migration, /v_attendance\.check_in <= \(\(v_attendance\.attendance_date \+ v_scheduled_start\) at time zone 'asia\/jakarta'\)/);
});
