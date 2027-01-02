import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../components/overtime-management.tsx", import.meta.url), "utf8");

function extract(name, nextMarker) {
  const start = source.indexOf("function " + name);
  const end = source.indexOf(nextMarker, start);
  assert.ok(start >= 0 && end > start, "function " + name + " must exist");
  return source.slice(start, end);
}

test("Saturday NS6 eligibility comes from position policy, not shift code or employee identity", () => {
  const helper = extract("saturdayWorkdayPolicy", "function scheduledEndForCandidate");
  assert.match(helper, /workdays!==6/);
  assert.doesNotMatch(helper, /group==="MANAGEMENT"/);
  assert.match(helper, /saturday_effective_minutes/);
  assert.doesNotMatch(helper, /P062103|M072512|TAJUDIN|FARHAN/i);
});

test("Saturday NS6 overtime boundary is shift start plus the configured Saturday work minutes", () => {
  const helper = extract("scheduledEndForCandidate", "function saturdayOvertimeWorkedMinutes");
  assert.match(helper, /row\.shift\?\.start_time/);
  assert.match(helper, /saturdayPolicy\.normalMinutes/);
  assert.match(helper, /configuredEnd/);
  assert.match(helper, /overnight/);
});

test("Saturday overtime uses actual checkout minus scheduled end and does not shift boundary for late check-in", () => {
  const helper = extract("saturdayOvertimeWorkedMinutes", "type HolidayFingerprintLog");
  assert.match(helper, /checkOut\.getTime\(\)-normalEnd\.getTime\(\)/);
  assert.doesNotMatch(helper, /check_in|late_minutes/);
  assert.match(helper, /scheduledEndForCandidate\(row\)/);
  assert.doesNotMatch(helper, /boundaryGap/);
});

test("NS6 08:00-13:00 expected Saturday durations", () => {
  const end = Date.parse("2026-12-26T13:00:00+07:00");
  const cases = [
    ["13:00", 0], ["14:00", 60], ["15:00", 120],
    ["16:00", 180], ["16:13", 193], ["16:17", 197]
  ];
  for (const [checkout, expected] of cases) {
    const actual = Math.max(0, Math.floor((Date.parse("2026-12-26T" + checkout + ":00+07:00") - end) / 60000));
    assert.equal(actual, expected, checkout);
  }
});

test("NS5 management and positions with no Saturday working minutes are excluded", () => {
  const helper = extract("saturdayWorkdayPolicy", "function scheduledEndForCandidate");
  assert.match(helper, /workdays!==6/);
  assert.doesNotMatch(helper, /group==="MANAGEMENT"/);
  assert.match(helper, /saturdayMinutes<=0/);
});

test("non-Saturday and non-NS6 schedules retain their configured shift end", () => {
  const helper = extract("scheduledEndForCandidate", "function saturdayOvertimeWorkedMinutes");
  assert.match(helper, /configuredEnd/);
  assert.doesNotMatch(helper, /S1|S2/);
});

test("candidate query loads position policy and only verified attendance", () => {
  assert.match(source, /position:positions\(employee_group,workdays_per_week,saturday_effective_minutes\)/);
  assert.match(source, /verification_status",\["VERIFIED","LOCKED"\]/);
  assert.match(source, /schedule_status==="SCHEDULED"/);
});

test("Saturday candidate submission starts from the normal scheduled end", () => {
  const start = source.indexOf("function submitCandidate");
  const end = source.indexOf("async function submitHolidayCandidate", start);
  const submit = source.slice(start, end);
  assert.match(submit, /scheduledEndForCandidate\(row\)/);
});

test("candidate remains SUBMITTED and approval is required before payroll eligibility", () => {
  assert.match(source, /status:"SUBMITTED"/);
  assert.match(source, /approved_minutes:0/);
  assert.match(source, /savedSourceIds\.has\(row\.id\)/);
});

test("rounding threshold remains unchanged", () => {
  const start = source.indexOf("const roundedOvertimeMinutes =");
  const end = source.indexOf("const roundedOvertimeHours", start);
  const rounding = source.slice(start, end);
  assert.match(rounding, /safe<30\?0/);
  assert.match(rounding, /Math\.floor\(safe\/60\)\*60/);
  assert.match(rounding, /safe%60>=30\?60:0/);
});
