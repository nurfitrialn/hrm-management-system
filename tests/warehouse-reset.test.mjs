import test from "node:test";
import assert from "node:assert/strict";

const FROM="2026-11-01";
const TO="2026-12-31";
const inScope=(date)=>date>=FROM&&date<=TO;
const wholeImport=(rows)=>rows.length>0&&rows.every(r=>r.importId!==null&&r.importId!==undefined&&r.department==="WAREHOUSE"&&inScope(r.date)&&r.employeeResolved===true);
const wholeBatch=(rows)=>rows.length>0&&rows.every(r=>r.department==="WAREHOUSE"&&inScope(r.date));

test("target interval is inclusive and excludes dates outside November-December 2026",()=>{
  assert.equal(inScope("2026-11-01"),true);
  assert.equal(inScope("2026-12-31"),true);
  assert.equal(inScope("2026-10-31"),false);
  assert.equal(inScope("2027-01-01"),false);
});
test("raw import is eligible only when every raw row resolves to Warehouse and target date",()=>{
  assert.equal(wholeImport([{importId:"batch-1",department:"WAREHOUSE",date:"2026-11-03",employeeResolved:true},{importId:"batch-1",department:"WAREHOUSE",date:"2026-12-02",employeeResolved:true}]),true);
  assert.equal(wholeImport([{department:"WAREHOUSE",date:"2026-11-03",employeeResolved:true},{department:"PRODUKSI",date:"2026-11-03",employeeResolved:true}]),false);
  assert.equal(wholeImport([{department:"WAREHOUSE",date:"2026-11-03",employeeResolved:true},{department:null,date:"2026-11-03",employeeResolved:false}]),false);
  assert.equal(wholeImport([{department:"WAREHOUSE",date:"2026-10-31",employeeResolved:true,importId:"batch-1"}]),false);
  assert.equal(wholeImport([{department:"WAREHOUSE",date:"2026-11-03",employeeResolved:true,importId:null}]),false);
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

test("reset is blocked when a Warehouse schedule batch contains another department or date",()=>{
  const safe=wholeBatch([{department:"WAREHOUSE",date:"2026-11-01"},{department:"WAREHOUSE",date:"2026-12-31"}]);
  const mixedDepartment=wholeBatch([{department:"WAREHOUSE",date:"2026-11-01"},{department:"PRODUKSI",date:"2026-11-02"}]);
  const mixedDate=wholeBatch([{department:"WAREHOUSE",date:"2026-11-01"},{department:"WAREHOUSE",date:"2027-01-01"}]);
  assert.equal(safe,true);assert.equal(mixedDepartment,false);assert.equal(mixedDate,false);
});

test("payroll snapshots and payment evidence block reset regardless of draft/final status",()=>{
  const blocks=(rows)=>rows.some(r=>
    (r.status!=="REJECTED"&&r.hasWarehouseDetail)||
    (r.hasWarehouseDetail&&(r.paymentReference||r.paymentRecordedAt||r.paymentRecordedBy))
  );
  assert.equal(blocks([{status:"DRAFT",hasWarehouseDetail:true}]),true);
  assert.equal(blocks([{status:"PAID",hasWarehouseDetail:true,paymentReference:"BANK-001"}]),true);
  assert.equal(blocks([{status:"REJECTED",hasWarehouseDetail:true}]),false);
  assert.equal(blocks([{status:"REJECTED",hasWarehouseDetail:true,paymentRecordedAt:"2026-12-05"}]),true);
  assert.equal(blocks([{status:"DRAFT",hasWarehouseDetail:false}]),false);
});

test("preview cannot execute if any mixed import, unbatched schedule, mixed batch, or payroll dependency exists",()=>{
  const canExecute=({mixedImport=0,unbatched=0,mixedBatch=0,payroll=0})=>
    mixedImport===0&&unbatched===0&&mixedBatch===0&&payroll===0;
  assert.equal(canExecute({}),true);
  assert.equal(canExecute({mixedImport:1}),false);
  assert.equal(canExecute({unbatched:1}),false);
  assert.equal(canExecute({mixedBatch:1}),false);
  assert.equal(canExecute({payroll:1}),false);
});

test("unbatched raw fingerprint is excluded because it cannot be safely deleted by import batch",()=>{
  const eligible=(row)=>row.importId!==null&&row.importId!==undefined&&row.department==="WAREHOUSE"&&inScope(row.date)&&row.employeeResolved===true;
  assert.equal(eligible({importId:"batch-1",department:"WAREHOUSE",date:"2026-11-15",employeeResolved:true}),true);
  assert.equal(eligible({importId:null,department:"WAREHOUSE",date:"2026-11-15",employeeResolved:true}),false);
});
