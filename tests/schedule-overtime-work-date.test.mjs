import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../components/shift-schedule.tsx", import.meta.url), "utf8");

test("schedule generation uses overtime_records.work_date consistently", () => {
  assert.doesNotMatch(source, /overtime_date/);
  assert.match(source, /from\("overtime_records"\)\.select\("employee_id,work_date,status"\)/);
  assert.match(source, /\.gte\("work_date",scheduleFrom\)\.lte\("work_date",scheduleTo\)/);
  assert.match(source, /approvedOvertimeRows\|\|\[\]\)\.map\(\(x:any\)=>x\.employee_id\+"\|"\+x\.work_date\)/);
});

test("schedule regeneration still protects rows with approved overtime", () => {
  assert.match(source, /approvedOvertimeSet\.has\(key\)/);
  assert.match(source, /APPROVED","PAID/);
});
