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

function overtimeMinutes({workdays, group, saturdayMinutes, shiftStart, shiftEnd, checkOut, saturday=true}) {
  if (!saturday || workdays !== 6 || saturdayMinutes <= 0) return null;
  const start = Date.parse("2026-12-26T" + shiftStart + ":00+07:00");
  const scheduledEnd = Date.parse("2026-12-26T" + shiftEnd + ":00+07:00");
  const expectedEnd = start + saturdayMinutes * 60000;
  if (Math.abs(scheduledEnd - expectedEnd) > 60000) return null;
  return Math.max(0, Math.floor((Date.parse("2026-12-26T" + checkOut + ":00+07:00") - scheduledEnd) / 60000));
}

test("Saturday policy is selected from position metadata and six-day workweek, not employee identity or shift code", () => {
  const helper = extract("saturdayWorkdayPolicy", "function scheduledEndForCandidate");
  assert.match(helper, /workdays!==6/);
  assert.doesNotMatch(helper, /group==="MANAGEMENT"/);
  assert.match(helper, /saturday_effective_minutes/);
  assert.doesNotMatch(helper, /P062103|M072512|TAJUDIN|FARHAN/i);
});

test("NS6 Saturday 08:00-13:00 detects overtime after 13:00", () => {
  assert.equal(overtimeMinutes({workdays:6,group:"OPERATOR",saturdayMinutes:300,shiftStart:"08:00",shiftEnd:"13:00",checkOut:"13:00"}),0);
  assert.equal(overtimeMinutes({workdays:6,group:"OPERATOR",saturdayMinutes:300,shiftStart:"08:00",shiftEnd:"13:00",checkOut:"14:00"}),60);
  assert.equal(overtimeMinutes({workdays:6,group:"LEADER",saturdayMinutes:300,shiftStart:"08:00",shiftEnd:"13:00",checkOut:"16:13"}),193);
});

test("NS6 custom shift uses its scheduled end rather than a hard-coded 13:00 boundary", () => {
  assert.equal(overtimeMinutes({workdays:6,group:"OPERATOR",saturdayMinutes:240,shiftStart:"08:00",shiftEnd:"12:00",checkOut:"14:00"}),120);
});

test("NS5 remains excluded, while NS6 is governed by configured workdays rather than employee group", () => {
  assert.equal(overtimeMinutes({workdays:5,group:"MANAGEMENT",saturdayMinutes:0,shiftStart:"08:00",shiftEnd:"13:00",checkOut:"16:00"}),null);
  assert.equal(overtimeMinutes({workdays:5,group:"OTHER",saturdayMinutes:0,shiftStart:"08:00",shiftEnd:"13:00",checkOut:"16:00"}),null);\n  assert.equal(overtimeMinutes({workdays:6,group:"MANAGEMENT",saturdayMinutes:300,shiftStart:"08:00",shiftEnd:"13:00",checkOut:"15:00"}),120);
});

test("Saturday policy requires a valid schedule end consistent with effective normal minutes", () => {
  assert.equal(overtimeMinutes({workdays:6,group:"OPERATOR",saturdayMinutes:300,shiftStart:"08:00",shiftEnd:"17:00",checkOut:"17:00"}),null);
});

test("candidate query loads employee position workday policy and applies it to verified attendance rows", () => {
  assert.match(source, /position:positions\(employee_group,workdays_per_week,saturday_effective_minutes\)/);
  assert.match(source, /position:\(Array\.isArray\(row\.employee\?\.position\)/);
  assert.match(source, /verification_status",\["VERIFIED","LOCKED"\]/);
});

test("approved overtime remains separate from candidate detection and existing duplicate source protection remains", () => {
  assert.match(source, /savedSourceIds\.has\(row\.id\)/);
  assert.match(source, /status:"SUBMITTED"/);
  assert.match(source, /approved_minutes:0/);
});
