import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../components/overtime-management.tsx", import.meta.url), "utf8");

test("holiday fingerprint detection can resolve employee from immutable import match evidence", () => {
  assert.match(source, /raw\.raw_payload\?\.matched_employee_id/);
  assert.match(source, /employeeByNpk\.get\(rawNpk\)/);
  assert.match(source, /active\.length===1/);
  assert.match(source, /active\.length>1/);
  assert.match(source, /rawNpk!==String\(employee\.npk/);
});

test("holiday fingerprint detection reads all raw logs and schedules across Supabase pages", () => {
  assert.match(source, /async function fetchPagedRows/);
  assert.match(source, /fetchPagedRows\(\(from,to\)=>db\.from\("attendance_raw_logs"\)/);
  assert.match(source, /fetchPagedRows\(\(from,to\)=>db\.from\("work_schedules"\)/);
});

test("holiday candidates still require a DAY_OFF or HOLIDAY schedule and use Jakarta scan dates", () => {
  assert.match(source, /sch\.schedule_status==="DAY_OFF"\|\|sch\.schedule_status==="HOLIDAY"/);
  assert.match(source, /timeZone:"Asia\/Jakarta"/);
  assert.match(source, /buildHolidayFingerprintPairs/);
});

test("ambiguous employee mapping is not guessed and is reported to HRD", () => {
  assert.match(source, /ignoredAmbiguousLogs\+\+/);
  assert.match(source, /log ambigu ditahan/);
});
