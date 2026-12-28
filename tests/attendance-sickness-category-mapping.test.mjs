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
  assert.match(source, /SKD = sakit dengan surat keterangan dokter/);
});

test("sickness calendar export includes summary totals and daily calendar codes", () => {
  assert.ok(source.includes('const summaryHeaders=["LEMBUR","OFF","CUTI SP (C1)","CUTI THN","SKD","SAKIT","SAKIT-KK","IZIN","ALFA","TK HADIR","HADIR"]'));
  assert.ok(source.includes("const codesForEmployee=days.map(date=>codeFor(emp,date))"));
  assert.ok(source.includes('codesForEmployee.filter(x=>x==="SKD").length'));
  assert.ok(source.includes('codesForEmployee.filter(x=>x==="SAKIT-TANPA-SKD").length'));
  assert.ok(source.includes('codesForEmployee.filter(x=>x==="SAKIT-KK").length'));
  assert.ok(source.includes("...totals,...codesForEmployee"));
  assert.ok(source.includes('xSplit:16,ySplit:1,topLeftCell:"Q2"'));
});

test("calendar weekday and Sunday holiday detection use timezone-stable date parsing", () => {
  assert.equal(new Date("2026-11-29T00:00:00Z").getUTCDay(), 0);
  assert.equal(new Date("2026-11-30T00:00:00Z").getUTCDay(), 1);
  assert.ok(source.includes('new Date(date+"T00:00:00Z").getUTCDay()'));
  assert.doesNotMatch(source, /new Date\(date\+"T00:00:00"\)\.getDay\(\)/);
});
