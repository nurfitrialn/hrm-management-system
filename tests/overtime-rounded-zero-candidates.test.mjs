import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../components/overtime-management.tsx", import.meta.url), "utf8");

// Mirror the existing PT APP rounding policy: less than 30 minutes is zero;
// 30 minutes rounds up to one hour.
function roundedOvertimeMinutes(rawMinutes) {
  return rawMinutes < 30 ? 0 : Math.floor((rawMinutes + 30) / 60) * 60;
}

test("PT APP rounding excludes less than 30 minutes", () => {
  for (const minutes of [0, 1, 3, 17, 29, -5]) {
    assert.equal(roundedOvertimeMinutes(minutes), 0, `${minutes} minutes must not create a candidate`);
  }
});

test("PT APP rounding retains positive overtime candidates", () => {
  assert.equal(roundedOvertimeMinutes(30), 60);
  assert.equal(roundedOvertimeMinutes(59), 60);
  assert.equal(roundedOvertimeMinutes(60), 60);
  assert.equal(roundedOvertimeMinutes(89), 60);
  assert.equal(roundedOvertimeMinutes(90), 120);
});

test("ordinary fingerprint candidate source filter uses rounded minutes, not raw positive minutes", () => {
  assert.match(
    source,
    /\.filter\(row=>roundedOvertimeMinutes\(overtimeNetMinutes\(row\)\)>0\)/,
  );
  assert.doesNotMatch(
    source,
    /\.filter\(row=>overtimeNetMinutes\(row\)>0\)/,
  );
});

test("send-to-HRD action is disabled when rounded overtime is zero", () => {
  assert.match(
    source,
    /disabled=\{\{!!busy\|\|roundedOvertimeMinutes\(candidateDuration\(row\)\)<=0\}\}/,
  );
});

test("holiday fingerprint candidate generation remains a separate path", () => {
  assert.match(source, /const holidayRows:HolidayCandidate\[\]=\[\]/);
  assert.match(source, /setHolidayCandidates\(holidayRows\)/);
});
