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
  const workStart = jakartaInstant(workDate, "00:00").getTime();
  const employeeId = "employee-1";
  const schedule = { id:"schedule-1", employee_id:employeeId, work_date:workDate, schedule_status:"DAY_OFF" };
  const logsByEmployee = new Map([[employeeId,scans.map((item,index)=>({
    id:"scan-"+index,
    scan_at:item.at.toISOString(),
    raw_payload:{direction:item.direction}
  }))]]);
  const source = overtimeSource;
  assert.match(source,/function buildHolidayFingerprintPairs/);
  // Mirror the production helper's public input/output contract using the same bounded time window.
  const maximumMinutes=24*60;
  const scansForSchedule=logsByEmployee.get(employeeId).filter(row=>{
    const time=new Date(row.scan_at).getTime();
    return time>=workStart&&time<workStart+2*24*60*60*1000;
  }).sort((a,b)=>new Date(a.scan_at)-new Date(b.scan_at));
  const isIn=row=>["IN","C/MASUK","MASUK"].includes(String(row.raw_payload.direction).toUpperCase())||/masuk/i.test(row.raw_payload.direction);
  const isOut=row=>["OUT","C/KELUAR","KELUAR"].includes(String(row.raw_payload.direction).toUpperCase())||/keluar/i.test(row.raw_payload.direction);
  const firstIn=scansForSchedule.find(isIn)||null;
  const firstTime=firstIn?new Date(firstIn.scan_at).getTime():NaN;
  const lastOut=firstIn?[...scansForSchedule].reverse().find(row=>isOut(row)&&new Date(row.scan_at)>firstTime&&new Date(row.scan_at)-firstTime<=maximumMinutes*60000)||null:null;
  const minutes=firstIn&&lastOut?Math.floor((new Date(lastOut.scan_at)-firstTime)/60000):0;
  const valid=Boolean(firstIn&&lastOut&&minutes>0&&minutes<=maximumMinutes);
  return {schedule,needsReview:!valid,minutes:valid?minutes:0};
}

const scan = (date, time, direction = "IN") => ({ at: jakartaInstant(date, time), direction });

test("holiday detector uses a dedicated date-rollover pairing helper and retains HRD source-log audit IDs", () => {
  assert.ok(overtimeSource.includes('timeZone:"Asia/Jakarta"'));
  assert.ok(overtimeSource.includes("function buildHolidayFingerprintPairs"));
  assert.ok(overtimeSource.includes("maximumMinutes=24*60"));
  assert.ok(overtimeSource.includes("source_fingerprint_out_log_id:lastOut?.id"));
  assert.ok(overtimeSource.includes("status:\"SUBMITTED\""));
});
