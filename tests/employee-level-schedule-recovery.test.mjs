import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const sql=fs.readFileSync("supabase/migrations/100_employee_scoped_legacy_schedule_recovery.sql","utf8");
const ui=fs.readFileSync("components/shift-schedule.tsx","utf8");

test("employee-level preview returns employee identities and schedule detail metadata",()=>{
  assert.match(sql,/\bemployees\b/);
  assert.match(sql,/schedule_count/);
  assert.match(sql,/p_employee_ids uuid\[\] default null/);
  assert.match(ui,/Cari NPK \/ nama karyawan/);
  assert.match(ui,/Lihat jadwal/);
});

test("selected employees are explicitly passed to the recovery RPC",()=>{
  assert.match(ui,/p_employee_ids:recoverySelectedEmployees/);
  assert.match(ui,/Pulihkan /);
  assert.match(ui,/recoverySelectedEmployees\.length/);
  assert.match(ui,/Karyawan Terpilih/);
  assert.match(sql,/if p_employee_ids is null or cardinality\(p_employee_ids\)=0 then/);
  assert.match(sql,/e\.id=any\(p_employee_ids\)/);
});

test("recovery only updates batch_id on existing orphan schedule rows",()=>{
  const fn=sql.slice(sql.indexOf("create or replace function public.recover_legacy_schedule_batch_history"));
  assert.match(fn,/ws\.batch_id is null/);
  assert.match(fn,/set batch_id=v_batch_id/);
  assert.doesNotMatch(fn,/set\s+schedule_status\s*=/i);
  assert.doesNotMatch(fn,/set\s+shift_id\s*=/i);
  assert.doesNotMatch(fn,/delete\s+from\s+public\.work_schedules/i);
});

test("report export and explicit selection controls are available",()=>{
  assert.match(ui,/Export Detail Excel/);
  assert.match(ui,/Pilih Semua Hasil Preview/);
  assert.match(ui,/Batalkan Pilihan/);
  assert.match(ui,/total_employees_processed/);
});

test("preview backward compatibility remains, but unrestricted legacy recovery signature is removed",()=>{
  assert.match(sql,/preview_legacy_schedule_batch_recovery\(date,date,uuid,text\) to authenticated/);
  assert.match(sql,/drop function if exists public\.recover_legacy_schedule_batch_history\(date,date,uuid,text,boolean\)/);
  assert.match(sql,/recover_legacy_schedule_batch_history\(date,date,uuid,text,boolean,uuid\[\]\) to authenticated/);
  assert.doesNotMatch(sql,/grant execute on function public\.recover_legacy_schedule_batch_history\(date,date,uuid,text,boolean\) to authenticated/);
});
