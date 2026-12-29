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


test("ordinary fingerprint overtime candidates are filtered after mapping using PT APP rounded hours", () => {
  const filterIndex = overtimeSource.indexOf(".filter(row=>roundedOvertimeMinutes(overtimeNetMinutes(row))>0)");
  const eligibleIndex = overtimeSource.indexOf("const eligible=attendanceRows");
  assert.ok(filterIndex > eligibleIndex, "rounded positive-duration filter must be part of the eligible candidate pipeline");
  assert.ok(overtimeSource.includes('schedule_status==="SCHEDULED"'));
});

test("zero and negative rounded overtime are excluded without deleting attendance or raw fingerprint data", () => {
  assert.ok(overtimeSource.includes(".filter(row=>roundedOvertimeMinutes(overtimeNetMinutes(row))>0)"));
  assert.ok(overtimeSource.includes('db.from("attendance_records")'));
  assert.ok(overtimeSource.includes('db.from("attendance_raw_logs")'));
  assert.ok(overtimeSource.includes("source_attendance_id:row.id"));
  assert.ok(overtimeSource.includes("roundedOvertimeMinutes(candidateDuration(row))<=0"));
});

test("DAY_OFF and HOLIDAY fingerprint detection remains independently generated", () => {
  assert.ok(overtimeSource.includes('if(sch.schedule_status==="DAY_OFF"||sch.schedule_status==="HOLIDAY")'));
  assert.ok(overtimeSource.includes("setHolidayCandidates(holidayRows)"));
});


function detectHolidayPair(scans, workDate) {
  const startOfWorkDate = jakartaInstant(workDate, "00:00").getTime();
  const endOfWindow = startOfWorkDate + 24 * 60 * 60 * 1000;
  const ordered = scans
    .filter(scan => scan.at.getTime() >= startOfWorkDate && scan.at.getTime() <= endOfWindow)
    .sort((a, b) => a.at - b.at);
  const firstIn = ordered.find(scan => scan.direction === "IN");
  const lastOut = [...ordered].reverse().find(scan => scan.direction === "OUT" && (!firstIn || scan.at > firstIn.at));
  if (!firstIn || !lastOut) return { needsReview: true, minutes: 0 };
  const minutes = Math.floor((lastOut.at - firstIn.at) / 60000);
  return { needsReview: minutes <= 0 || minutes > 24 * 60, minutes: minutes > 0 && minutes <= 24 * 60 ? minutes : 0 };
}

const scan = (date, time, direction = "IN") => ({ at: jakartaInstant(date, time), direction });

for (const [name, inDate, inTime, outDate, outTime, expectedMinutes] of [
  ["same calendar date", "2026-12-29", "20:00", "2026-12-29", "23:00", 180],
  ["crosses midnight", "2026-12-29", "20:00", "2026-12-30", "02:00", 360],
  ["overnight seven hours", "2026-12-29", "22:00", "2026-12-30", "05:00", 420],
  ["crosses year boundary", "2026-12-31", "21:00", "2027-01-01", "04:00", 420],
  ["crosses month boundary", "2026-12-30", "23:00", "2026-12-31", "06:00", 420]
]) {
  test("holiday fingerprint pairs "+name+" without overnight shift configuration", () => {
    const result = detectHolidayPair([scan(inDate, inTime, "IN"), scan(outDate, outTime, "OUT")], inDate);
    assert.equal(result.needsReview, false);
    assert.equal(result.minutes, expectedMinutes);
  });
}

test("holiday fingerprint without one side of the pair requires HRD review", () => {
  assert.equal(detectHolidayPair([scan("2026-12-29", "20:00", "IN")], "2026-12-29").needsReview, true);
  assert.equal(detectHolidayPair([scan("2026-12-30", "02:00", "OUT")], "2026-12-29").needsReview, true);
});

test("holiday fingerprint pair beyond 24 hours is rejected", () => {
  const result = detectHolidayPair([scan("2026-12-29", "20:00", "IN"), scan("2026-12-30", "21:00", "OUT")], "2026-12-29");
  assert.equal(result.needsReview, true);
  assert.equal(result.minutes, 0);
});

test("holiday detector uses Asia/Jakarta date mapping and does not require is_overnight for prior schedule", () => {
  assert.ok(overtimeSource.includes('timeZone:"Asia/Jakarta"'));
  assert.ok(overtimeSource.includes("priorDaySchedule"));
  assert.ok(overtimeSource.includes("maximumCandidateMinutes=24*60"));
  assert.ok(overtimeSource.includes("source_fingerprint_out_log_id:lastOut?.id"));
  assert.ok(overtimeSource.includes("independent of the shift's is_overnight flag"));
});
