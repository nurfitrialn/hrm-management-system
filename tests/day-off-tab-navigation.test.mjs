import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sidebar = readFileSync(new URL("../components/sidebar.tsx", import.meta.url), "utf8");
const navigation = readFileSync(new URL("../lib/hrm/navigation.ts", import.meta.url), "utf8");
const schedule = readFileSync(new URL("../components/shift-schedule.tsx", import.meta.url), "utf8");
const route = readFileSync(new URL("../app/[...module]/page.tsx", import.meta.url), "utf8");
const redirect = readFileSync(new URL("../components/day-off-route-redirect.tsx", import.meta.url), "utf8");
const dayOff = readFileSync(new URL("../components/day-off-management.tsx", import.meta.url), "utf8");

test("standalone day-off item is removed from sidebar and module navigation", () => {
  assert.doesNotMatch(sidebar, /Jadwal OFF \/ DAY OFF/);
  assert.doesNotMatch(sidebar, /href: \"\/day-off\"/);
  assert.doesNotMatch(navigation, /href: \"\/day-off\"/);
});

test("Shift & Jadwal integrates day-off status editing into the main work calendar", () => {
  assert.doesNotMatch(schedule, /<DayOffManagement\/>/);
  assert.doesNotMatch(schedule, />3\. Jadwal OFF<\/button>/);
  assert.match(schedule, /Kalender Jadwal Kerja/);
  assert.match(schedule, /<option value="DAY_OFF">OFF \/ Libur<\/option>/);
  assert.match(schedule, /<option value="HOLIDAY">Libur Nasional \/ Libur Khusus<\/option>/);
  assert.match(schedule, />Riwayat Perubahan<\/button>/);
});

test("legacy /day-off route is still statically generated and redirected to the new tab", () => {
  assert.match(route, /module: \[\"day-off\"\]/);
  assert.match(route, /path === \"\/day-off\"/);
  assert.match(route, /DayOffRouteRedirect/);
  assert.match(redirect, /router\.replace\(\"\/schedules\/\?tab=day-off\"\)/);
});

test("existing day-off business logic remains the reused component", () => {
  assert.match(schedule, /import \{ DayOffManagement \}/);
  assert.match(dayOff, /from\(\"work_schedules\"\)/);
  assert.match(dayOff, /attendance_raw_logs/);
  assert.match(dayOff, /fingerprint_employee_mappings/);
});
