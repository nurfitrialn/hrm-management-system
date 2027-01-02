import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const source = fs.readFileSync("components/shift-schedule.tsx", "utf8");

test("planner reloads persisted work schedules when the selected period changes", () => {
  assert.match(source, /useEffect\(\(\)=>\{void loadScheduleData\(\);\},\[scheduleFrom,scheduleTo\]\)/);
  assert.match(source, /setScheduleRows\(\[\]\)/);
  assert.match(source, /\.gte\("work_date",scheduleFrom\)\.lte\("work_date",scheduleTo\)\.order\("work_date",\{ascending:true\}\)\.order\("employee_id",\{ascending:true\}\)\.range\(0,9999\)/);
});

test("older planner requests cannot overwrite a more recent date-range response", () => {
  assert.match(source, /const scheduleLoadSequence=useRef\(0\)/);
  assert.match(source, /const requestId=\+\+scheduleLoadSequence\.current/);
  assert.match(source, /if\(requestId!==scheduleLoadSequence\.current\)return/);
  assert.match(source, /if\(requestId===scheduleLoadSequence\.current\)setScheduleError/);
  assert.match(source, /if\(requestId===scheduleLoadSequence\.current\)setScheduleLoading\(false\)/);
});

test("planner renders the persisted schedule status before applying a default", () => {
  assert.match(source, /const status=row\?row\.schedule_status:\(holidayStatus\|\|\(sundayPlantOne\?"DAY_OFF":defaultDayStatus\(e,d\)\)\)/);
  assert.match(source, /const shiftId=row\?row\.shift_id:scheduleShift/);
  assert.doesNotMatch(source, /const status=row\?\.schedule_status\|\|\(holidayStatus/);
});
