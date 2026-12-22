import test from "node:test";
import assert from "node:assert/strict";

const FROM="2026-11-01";
const TO="2026-12-31";
const inScope=(date)=>date>=FROM&&date<=TO;
const wholeImport=(rows)=>rows.length>0&&rows.every(r=>r.department==="WAREHOUSE"&&inScope(r.date)&&r.employeeResolved===true);
const wholeBatch=(rows)=>rows.length>0&&rows.every(r=>r.department==="WAREHOUSE"&&inScope(r.date));

test("target interval is inclusive and excludes dates outside November-December 2026",()=>{
  assert.equal(inScope("2026-11-01"),true);
  assert.equal(inScope("2026-12-31"),true);
  assert.equal(inScope("2026-10-31"),false);
  assert.equal(inScope("2027-01-01"),false);
});
test("raw import is eligible only when every raw row resolves to Warehouse and target date",()=>{
  assert.equal(wholeImport([{department:"WAREHOUSE",date:"2026-11-03",employeeResolved:true},{department:"WAREHOUSE",date:"2026-12-02",employeeResolved:true}]),true);
  assert.equal(wholeImport([{department:"WAREHOUSE",date:"2026-11-03",employeeResolved:true},{department:"PRODUKSI",date:"2026-11-03",employeeResolved:true}]),false);
  assert.equal(wholeImport([{department:"WAREHOUSE",date:"2026-11-03",employeeResolved:true},{department:null,date:"2026-11-03",employeeResolved:false}]),false);
  assert.equal(wholeImport([{department:"WAREHOUSE",date:"2026-10-31",employeeResolved:true}]),false);
});
test("schedule batch is mixed if any schedule belongs to another department or date range",()=>{
  assert.equal(wholeBatch([{department:"WAREHOUSE",date:"2026-11-01"},{department:"WAREHOUSE",date:"2026-12-31"}]),true);
  assert.equal(wholeBatch([{department:"WAREHOUSE",date:"2026-11-01"},{department:"PRODUKSI",date:"2026-11-02"}]),false);
  assert.equal(wholeBatch([{department:"WAREHOUSE",date:"2026-11-01"},{department:"WAREHOUSE",date:"2027-01-02"}]),false);
});
test("payroll cycles intersecting target dates are 29-28 windows",()=>{
  const periods=[["2026-10-29","2026-11-28"],["2026-11-29","2026-12-28"],["2026-12-29","2027-01-28"]];
  assert.deepEqual(periods.filter(([a,b])=>a<=TO&&b>=FROM),periods);
});
