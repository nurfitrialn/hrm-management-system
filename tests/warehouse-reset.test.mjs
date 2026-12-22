import test from "node:test";
import assert from "node:assert/strict";
import { WAREHOUSE_RESET_SCOPE, isWarehouseResetDate, isWholeWarehouseResetImport, isWholeWarehouseScheduleBatch } from "../lib/warehouse-reset.ts";

test("reset scope is fixed to Warehouse Nov-Dec 2026",()=>{
  assert.deepEqual(WAREHOUSE_RESET_SCOPE,{department:"WAREHOUSE",from:"2026-11-01",to:"2026-12-31"});
  assert.equal(isWarehouseResetDate("2026-11-01"),true);
  assert.equal(isWarehouseResetDate("2026-12-31"),true);
  assert.equal(isWarehouseResetDate("2026-10-31"),false);
  assert.equal(isWarehouseResetDate("2027-01-01"),false);
});
test("shared or mixed fingerprint imports are excluded",()=>{
  assert.equal(isWholeWarehouseResetImport([{npk:"W1",date:"2026-11-05",department:"WAREHOUSE"},{npk:"W2",date:"2026-12-02",department:"WAREHOUSE"}]),true);
  assert.equal(isWholeWarehouseResetImport([{npk:"W1",date:"2026-11-05",department:"WAREHOUSE"},{npk:"P1",date:"2026-11-05",department:"PRODUKSI"}]),false);
  assert.equal(isWholeWarehouseResetImport([{npk:"W1",date:"2026-10-30",department:"WAREHOUSE"}]),false);
  assert.equal(isWholeWarehouseResetImport([{npk:"?",date:"2026-11-05",department:null}]),false);
});
test("mixed schedule batches are excluded",()=>{
  assert.equal(isWholeWarehouseScheduleBatch([{department:"WAREHOUSE",date:"2026-11-01"},{department:"WAREHOUSE",date:"2026-12-31"}]),true);
  assert.equal(isWholeWarehouseScheduleBatch([{department:"WAREHOUSE",date:"2026-11-01"},{department:"PRODUKSI",date:"2026-11-02"}]),false);
  assert.equal(isWholeWarehouseScheduleBatch([{department:"WAREHOUSE",date:"2027-01-01"}]),false);
});
