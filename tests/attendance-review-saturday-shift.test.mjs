import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const attendance = readFileSync(new URL("../components/attendance-daily.tsx", import.meta.url), "utf8");
const shifts = readFileSync(new URL("../components/shift-schedule.tsx", import.meta.url), "utf8");
const overtime = readFileSync(new URL("../components/overtime-management.tsx", import.meta.url), "utf8");

test("attendance review search and filters render before one complete review panel", () => {
  const searchBlock = attendance.indexOf('{(dataSection==="review"||dataSection==="complete"||dataSection==="single")&&<section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">');
  const reviewPanel = attendance.indexOf('{dataSection==="review"&&<section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">');
  assert.ok(searchBlock >= 0, "search/filter toolbar exists");
  assert.ok(reviewPanel > searchBlock, "search/filter toolbar is above the review panel");
  assert.equal((attendance.match(/Pemeriksaan Absensi \{locationTab/g) || []).length, 1, "only one complete review panel heading is rendered");
  assert.ok(attendance.includes('const reviewRows=useMemo(()=>filtered.filter(r=>r.verification_status==="UNVERIFIED"),[filtered]);'));
  assert.ok(attendance.includes("reviewRows.map(r=>"));
});

test("Saturday NS6 and S1 attendance uses 300 effective minutes without break deduction", () => {
  assert.ok(attendance.includes('const noSaturdayBreak=dow===6&&["NS6","S1"].includes(shift);'));
  assert.ok(attendance.includes("const breakMinutes=noSaturdayBreak?0:saturdayS2?50:"));
  assert.ok(attendance.includes("saturdayS2?250:noSaturdayBreak?300:"));
  assert.ok(attendance.includes('const manualSaturdayNoBreak=manualSaturday&&["NS6","S1"].includes(shift?.shift_code||"");'));
  assert.ok(attendance.includes("const manualEffectiveCap=manualSaturdayNoBreak?300:manualSaturdayS2?250:Number.MAX_SAFE_INTEGER;"));
  assert.ok(attendance.includes("Math.min(manualEffectiveCap,elapsed-breakMinutes)"));
});

test("Saturday S2 retains 50-minute break and 250 effective minutes", () => {
  assert.ok(attendance.includes('const saturdayS2=dow===6&&shift==="S2";'));
  assert.ok(attendance.includes("saturdayS2?50:"));
  assert.ok(attendance.includes("saturdayS2?250:"));
  assert.ok(attendance.includes("manualSaturdayS2?50:"));
  assert.ok(attendance.includes("manualEffectiveCap=manualSaturdayNoBreak?300:manualSaturdayS2?250:"));
});

test("Saturday shift configuration displays the correct NS6, S1 and S2 rules", () => {
  assert.ok(shifts.includes("Sabtu 08.00–13.00 tanpa istirahat (5 jam efektif / 300 menit)."));
  assert.ok(shifts.includes("Sabtu 16.00–21.00 dengan istirahat 50 menit (4 jam 10 menit efektif)."));
  assert.ok(shifts.includes("Tanpa istirahat untuk NS6/S1"));
  assert.ok(shifts.includes('if(saturday&&["NS6","S1"].includes(code||""))return "08:00–13:00";'));
  assert.ok(shifts.includes('if(saturday&&code==="S2")return "16:00–21:00";'));
});

test("Saturday overtime break deduction applies only to S2, not NS6 or S1", () => {
  assert.ok(overtime.includes('return saturday&&row.shift?.shift_code==="S2"?50:0;'));
});
