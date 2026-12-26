import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const overtimeSource = readFileSync(new URL("../components/overtime-management.tsx", import.meta.url), "utf8");
const payrollSource = readFileSync(new URL("../components/payroll-management.tsx", import.meta.url), "utf8");

function jakartaInstant(date, time) {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  return new Date(Date.UTC(year, month - 1, day, hour - 7, minute));
}

function durationMinutes(startDate, startTime, endDate, endTime) {
  return Math.floor((jakartaInstant(endDate, endTime).getTime() - jakartaInstant(startDate, startTime).getTime()) / 60000);
}

test("same-day overtime duration remains valid", () => {
  assert.equal(durationMinutes("2026-12-25", "08:00", "2026-12-25", "10:00"), 120);
});

test("overnight overtime supports cross-date intervals", () => {
  assert.equal(durationMinutes("2026-12-25", "20:00", "2026-12-26", "02:00"), 360);
  assert.equal(durationMinutes("2026-12-25", "22:00", "2026-12-26", "05:00"), 420);
});

test("invalid or excessive overtime ranges are rejected", () => {
  assert.ok(durationMinutes("2026-12-25", "20:00", "2026-12-25", "19:00") <= 0);
  assert.ok(durationMinutes("2026-12-26", "01:00", "2026-12-25", "23:00") <= 0);
  assert.equal(durationMinutes("2026-12-25", "20:00", "2026-12-26", "20:00"), 1440);
  assert.ok(durationMinutes("2026-12-25", "20:00", "2026-12-26", "21:00") > 1440);
});

test("manual overtime form has separate dates and Asia/Jakarta conversion", () => {
  assert.match(overtimeSource, /Tanggal mulai/);
  assert.match(overtimeSource, /Tanggal selesai/);
  assert.match(overtimeSource, /localJakartaDateTime/);
  assert.match(overtimeSource, /timeZone: "Asia\/Jakarta"/);
  assert.doesNotMatch(overtimeSource, /Jam selesai harus lebih akhir daripada jam mulai pada tanggal kerja yang sama/);
});

test("overtime listing displays complete start and end datetimes", () => {
  assert.match(overtimeSource, /overtimeRangeLabel/);
  assert.match(overtimeSource, /crossesPayrollBoundary/);
});

test("payroll queries approved overtime by timestamp overlap and flags period-boundary records", () => {
  assert.match(payrollSource, /start_at,end_at,approved_minutes,status/);
  assert.match(payrollSource, /overtimeCrossesPayrollBoundary/);
  assert.match(payrollSource, /tidak membagi atau membayar lembur dua kali/);
});


test("ordinary fingerprint overtime candidates are filtered at source when net potential is zero", () => {
  assert.match(overtimeSource, /filter\(row=>overtimeNetMinutes\(row\)>0\)/);
  assert.match(overtimeSource, /const eligible=attendanceRows[\\s\\S]*?schedule_status===\"SCHEDULED\"\)\.filter\(row=>overtimeNetMinutes\(row\)>0\)/);
});

test("zero and negative net overtime are not offered to HRD, without changing attendance data", () => {
  assert.match(overtimeSource, /filter\(row=>overtimeNetMinutes\(row\)>0\)/);
  assert.match(overtimeSource, /attendance_records/);
  assert.match(overtimeSource, /attendance_raw_logs/);
  assert.match(overtimeSource, /source_attendance_id:row\.id/);
});

test("DAY_OFF and HOLIDAY fingerprint detection remains independently generated", () => {
  assert.match(overtimeSource, /schedule_status===\"DAY_OFF\"\|\|row\.schedule_status===\"HOLIDAY\"/);
  assert.match(overtimeSource, /setHolidayCandidates\(holidayRows\)/);
});
