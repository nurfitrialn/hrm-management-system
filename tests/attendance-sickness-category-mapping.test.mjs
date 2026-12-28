import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../components/attendance-analysis.tsx", import.meta.url), "utf8");

test("approved sickness records map each database category to its own calendar code", () => {
  assert.match(source, /r\.sick_category==="WORK_ACCIDENT"\?"WORK_ACCIDENT":r\.sick_category==="SICK_UNPAID"\?"SICK_UNPAID":"SICK"/);
  assert.match(source, /category==="WORK_ACCIDENT"\?"SAKIT-KK":category==="SICK_UNPAID"\?"SAKIT-TANPA-SKD":category==="SKD"\?"SKD":null/);
});

test("SKD, unpaid sickness and work accident use separate summary columns", () => {
  assert.match(source, /codesForEmployee\.filter\(x=>x==="SKD"\)\.length/);
  assert.match(source, /codesForEmployee\.filter\(x=>x==="SAKIT-TANPA-SKD"\)\.length/);
  assert.match(source, /codesForEmployee\.filter\(x=>x==="SAKIT-KK"\)\.length/);
});

test("SKD calendar cells use green styling and unpaid sickness uses S", () => {
  assert.match(source, /shown==="SKD"\?"bg-emerald-100"/);
  assert.match(source, /"SAKIT-TANPA-SKD":"S"/);
  assert.match(source, /"SKD","Sakit dengan surat keterangan dokter"/);
});

test("sickness calendar export uses the same category-aware codeFor mapping", () => {
  assert.match(source, /const body=staff\.map\(\(emp,i\)=>\[i\+1,emp\.full_name,emp\.npk,emp\.departments\?\.name\|\|"",emp\.positions\?\.name\|\|"",\.\.\.days\.map\(date=>codeFor\(emp,date\)\)\]\);/);
});

test("sickness_records are used only when approved and replace same-day placeholders", () => {
  assert.match(source, /\.eq\("is_approved",true\)/);
  assert.match(source, /attendanceRows\.filter\(\(r:any\)=>!sickRows\.some\(\(s:any\)=>s\.employee_id===r\.employee_id&&s\.attendance_date===r\.attendance_date\)\)/);
});
