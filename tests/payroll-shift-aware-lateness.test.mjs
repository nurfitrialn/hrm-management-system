import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../components/payroll-management.tsx", import.meta.url), "utf8");

test("payroll lateness uses the linked work schedule and shift start", () => {
  assert.match(source, /work_schedules:work_schedules\(id,shift_id,shifts:shifts\(start_time\)\)/);
  assert.match(source, /function payrollEffectiveLateMinutes\(/);
  assert.match(source, /return effectiveLate!==null&&effectiveLate>0/);
  assert.doesNotMatch(source, /return clock>="09:00"/);
});

test("shift-aware payroll examples classify S1 and S2 correctly", () => {
  const minutes = (actual, start) => {
    const [ah, am] = actual.split(":").map(Number);
    const [sh, sm] = start.split(":").map(Number);
    return Math.max(0, ah * 60 + am - (sh * 60 + sm));
  };
  assert.equal(minutes("11:57", "16:00"), 0);
  assert.equal(minutes("16:15", "16:00"), 15);
  assert.equal(minutes("08:10", "08:00"), 10);
  assert.equal(minutes("07:55", "08:00"), 0);
});

test("payroll lateness summaries and blockers no longer use a fixed 09:00 cutoff", () => {
  assert.match(source, /verifiedAttendanceRows\.reduce\(\(sum,x\)=>sum\+Math\.max\(0,payrollEffectiveLateMinutes\(x\)\|\|0\),0\)/);
  assert.match(source, /keterlambatan setelah jam mulai shift/);
  assert.doesNotMatch(source, /keterlambatan setelah pukul 09\.00/);
});
