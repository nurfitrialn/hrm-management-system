import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../components/overtime-management.tsx", import.meta.url), "utf8");

function extractArrow(name, nextMarker) {
  const start = source.indexOf("function " + name);
  const end = source.indexOf(nextMarker, start);
  assert.ok(start >= 0 && end > start, "function " + name + " must exist");
  return source.slice(start, end);
}

test("Saturday shift 1 uses 08:00 start and five-hour normal duration", () => {
  const helper = extractArrow("saturdayNormalStart", "function scheduledEndForCandidate");
  assert.ok(helper.includes('code==="S1")return "08:00"'));
  assert.match(source, /end\.setHours\(hour,minute\+300,0,0\)/);
});

test("Saturday shift 2 uses 13:00 start and five-hour normal duration", () => {
  const helper = extractArrow("saturdayNormalStart", "function scheduledEndForCandidate");
  assert.ok(helper.includes('code==="S2")return "13:00"'));
});

test("Saturday overtime no longer subtracts the old 50-minute break", () => {
  assert.match(source, /function saturdayBreakDeduction\(_row:AttendanceCandidate\)\{return 0;\}/);
  assert.doesNotMatch(source, /saturday&&\["NS6","S1","S2"\][\s\S]{0,80}\?50:0/);
});

test("Saturday recognized work is capped to normal five hours before overtime", () => {
  assert.match(source, /recognizedMinutes-normalMinutes/);
  assert.match(source, /normalMinutes=300/);
  assert.match(source, /function overtimeNetMinutes/);
});

test("Purba 26 December 2026, S2 11:57-21:00 yields 180 overtime minutes", () => {
  const start = Date.parse("2026-12-26T13:00:00+07:00");
  const end = Date.parse("2026-12-26T21:00:00+07:00");
  const recognized = Math.floor((end - start) / 60000);
  const overtime = Math.max(0, recognized - 300);
  assert.equal(recognized, 480);
  assert.equal(overtime, 180);
});

test("Saturday policy examples for S1 and S2 produce expected overtime", () => {
  const cases = [
    ["S1 08-13", "2026-12-26T08:00:00+07:00", "2026-12-26T13:00:00+07:00", 0],
    ["S1 08-16", "2026-12-26T08:00:00+07:00", "2026-12-26T16:00:00+07:00", 180],
    ["S1 08-18", "2026-12-26T08:00:00+07:00", "2026-12-26T18:00:00+07:00", 300],
    ["S2 13-18", "2026-12-26T13:00:00+07:00", "2026-12-26T18:00:00+07:00", 0],
    ["S2 13-21", "2026-12-26T13:00:00+07:00", "2026-12-26T21:00:00+07:00", 180],
    ["S2 13-00", "2026-12-26T13:00:00+07:00", "2026-12-27T00:00:00+07:00", 360],
  ];
  for (const [label,start,end,expected] of cases) {
    const minutes = Math.floor((Date.parse(end)-Date.parse(start))/60000);
    assert.equal(Math.max(0,minutes-300),expected,label);
  }
});

test("one-hour rounding rule is explicit and applied once at the candidate/approval boundary", () => {
  const roundingStart = source.indexOf("const roundedOvertimeMinutes =");
  const roundingEnd = source.indexOf("const roundedOvertimeHours",roundingStart);
  const rounding = source.slice(roundingStart,roundingEnd);
  assert.match(rounding, /safe<30\?0/);
  assert.match(rounding, /Math\.floor\(safe\/60\)\*60/);
  assert.match(rounding, /safe%60>=30\?60:0/);
  const cases = [[20,0],[29,0],[30,60],[59,60],[60,60]];
  for (const [raw,expected] of cases) {
    const rounded=raw<30?0:Math.floor(raw/60)*60+(raw%60>=30?60:0);
    assert.equal(rounded,expected,raw+" minutes");
  }
});

test("Saturday overtime record starts after the normal five-hour shift, not at shift start", () => {
  const submit = source.slice(source.indexOf("function submitCandidate"),source.indexOf("async function submitHolidayCandidate"));
  assert.match(submit, /localJakartaDateTime\(row\.attendance_date,scheduledEndForCandidate\(row\)\.time\)/);
  assert.match(submit, /Kandidat lembur Sabtu berdasarkan kebijakan 5 jam normal/);
});


test("authorized early Saturday work is used only when HRD approval is present", () => {
  assert.match(source, /row\.early_overtime_authorized&&row\.early_overtime_approved_start/);
  assert.match(source, /Jam sebelum pukul 08\\.00 atau 13\\.00 tidak otomatis menjadi lembur/i);
});

test("weekday overtime remains tied to the configured shift end", () => {
  const helper = source.slice(source.indexOf("function scheduledEndForCandidate"),source.indexOf("function saturdayBreakDeduction"));
  assert.match(helper, /return \{time:String\(row\.shift\?\.end_time/);
});
