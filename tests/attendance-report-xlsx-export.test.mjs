import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../components/attendance-analysis.tsx", import.meta.url), "utf8");
const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));

test("attendance report exports use the installed xlsx library", () => {
  assert.ok(pkg.dependencies.xlsx, "xlsx must already be declared as a dependency");
  assert.match(source, /import \* as XLSX from "xlsx"/);
  assert.equal((source.match(/XLSX\.writeFile\(/g) || []).length, 2);
});

test("detail and calendar exports create separate Excel worksheets and xlsx filenames", () => {
  assert.match(source, /book_append_sheet\(wb,ws,"Rincian Absensi"\)/);
  assert.match(source, /reportTab==="overall"\?"Absensi Keseluruhan":"Rekap Kalender"/);
  assert.match(source, /laporan-absensi-"\+from\+"-"\+to\+"\.xlsx/);
  assert.match(source, /rekap-kalender-absensi-/);
  assert.match(source, /laporan-absensi-keseluruhan-/);
});

test("attendance export buttons identify Excel format", () => {
  assert.equal((source.match(/Ekspor Excel \(\.xlsx\)/g) || []).length, 2);
  assert.doesNotMatch(source, /Ekspor Matriks CSV|Ekspor CSV/);
});

test("calendar report displays saved DAY_OFF as OFF before stale attendance rows", () => {
  const dayOffRule = source.indexOf('if(sch?.schedule_status==="DAY_OFF")return "OFF";');
  const attendanceRule = source.indexOf("   if(a){", dayOffRule);
  assert.notEqual(dayOffRule, -1, "saved DAY_OFF must resolve to OFF");
  assert.notEqual(attendanceRule, -1, "attendance fallback must still exist");
  assert.ok(dayOffRule < attendanceRule, "DAY_OFF must take priority over older attendance records");
  const sicknessRule = source.indexOf("if(sicknessMap.has(k))return sicknessMap.get(k)!;");
  const leaveRule = source.indexOf("if(leaveMap.has(k))return leaveMap.get(k)!;");
  assert.ok(dayOffRule < sicknessRule, "DAY_OFF must not be masked by sickness records");
  assert.ok(dayOffRule < leaveRule, "DAY_OFF must not be masked by approved leave records");
  assert.match(source, /if\(sch\?\.schedule_status==="HOLIDAY"\)return "LIBUR";/);
});


test("calendar schedule map deterministically prefers DAY_OFF and HOLIDAY over duplicate SCHEDULED rows", () => {
  assert.ok(source.includes("const schedulePriority:Record<string,number>={SCHEDULED:1,DAY_OFF:2,HOLIDAY:3};"));
  assert.ok(source.includes("if(!current||nextPriority>=currentPriority)scheduleMap.set(scheduleKey,schedule);"));
  assert.ok(source.includes("// Duplicate employee/date rows can exist"));
});
