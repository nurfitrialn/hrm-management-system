import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../components/shift-schedule.tsx", import.meta.url), "utf8");

test("schedule audit expects NS5 for management and fixed five-day positions", () => {
  const start = source.indexOf("async function generateSchedule");
  const end = source.indexOf("async function applyNonShiftSchedule", start);
  const fn = source.slice(start, end);
  assert.match(fn, /employee\.position\?\.employee_group==="MANAGEMENT"\|\|employee\.position\?\.workdays_per_week===5/);
  assert.match(fn, /shifts\.find\(s=>s\.shift_code==="NS5"&&s\.is_active\)/);
  assert.match(fn, /const expectedShiftId=expectedStatus==="SCHEDULED"\?\(employeeShift\?\.id\|\|null\):null/);
});

test("new schedule rows use each employee's resolved shift instead of one global default", () => {
  const start = source.indexOf("async function generateSchedule");
  const end = source.indexOf("async function applyNonShiftSchedule", start);
  const fn = source.slice(start, end);
  assert.match(fn, /shift_id:status==="SCHEDULED"\?row\.expectedShiftId:null/);
  assert.doesNotMatch(fn, /shift_id:status==="SCHEDULED"\?effectiveShiftId:null/);
});

test("schedule employee query loads the position workweek needed for per-employee mapping", () => {
  assert.match(source, /positions:positions\(name,employee_group,workdays_per_week,saturday_effective_minutes\)/);
});
