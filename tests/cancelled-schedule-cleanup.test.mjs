import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../supabase/migrations/089_cancelled_schedule_fingerprint_cleanup.sql", import.meta.url), "utf8").toLowerCase();
const compatibilityMigration = readFileSync(new URL("../supabase/migrations/090_restore_cancelled_schedule_preview_rpc_signature.sql", import.meta.url), "utf8").toLowerCase();

test("cleanup provides a read-only preview with batch, schedule and dependency counts", () => {
  for (const field of ["preview_cancelled_schedule_cleanup", "cancelled_batch_count", "safe_to_detach_count", "retained_with_dependencies_count", "attendance_dependency_count", "overtime_dependency_count", "payroll_dependency_count", "fingerprint_overtime_source_count"]) {
    assert.ok(migration.includes(field), `missing preview field: ${field}`);
  }
  assert.equal(migration.includes("\\\\n    'fingerprint_overtime_source_count'"), false);
});

test("cleanup detaches only dependency-free schedule batch links", () => {
  assert.ok(migration.includes("v_attendance=0 and v_overtime=0 and v_payroll=0 and v_fingerprint=0"));
  assert.ok(migration.includes("set batch_id=null"));
  assert.ok(!migration.includes("delete from public.work_schedules"));
  assert.ok(!migration.includes("delete from public.work_schedule_batches"));
});

test("cleanup protects attendance, overtime and payroll dependencies", () => {
  for (const table of ["public.attendance_records", "public.overtime_records", "public.payroll_details", "retained_with_dependencies"]) {
    assert.ok(migration.includes(table), `missing dependency protection: ${table}`);
  }
});

test("cleanup never deletes raw fingerprint logs or attendance/payroll transactions", () => {
  for (const table of ["public.attendance_raw_logs", "public.attendance_records", "public.overtime_records", "public.payroll_details"]) {
    assert.ok(!migration.includes(`delete from ${table}`), `unexpected deletion from ${table}`);
  }
  assert.ok(migration.includes("fingerprint_raw_logs_deleted',0"));
});

test("cleanup records row-level and operation audit evidence", () => {
  assert.ok(migration.includes("cancelled_schedule_cleanup_audit"));
  assert.ok(migration.includes("cancelled_schedule_batch_cleanup"));
  assert.ok(migration.includes("actor_id"));
});

test("cleanup requires HRD/SUPER_ADMIN authorization for preview and execute", () => {
  assert.equal(migration.split("not public.is_hr_admin()").length - 1, 2);
  assert.ok(migration.includes("revoke all on function public.execute_cancelled_schedule_cleanup"));
});

test("per-batch preview accepts an optional batch id and scopes all aggregates", () => {
  for (const snippet of ["preview_cancelled_schedule_cleanup(p_batch_id uuid)", "ws.batch_id=p_batch_id", "'scope_batch_id',p_batch_id", "safe_counts as", "retained_counts as", "execute_cancelled_schedule_cleanup(p_batch_ids uuid[]"]) {
    assert.ok(migration.includes(snippet), `missing batch-scoped behavior: ${snippet}`);
  }
});

test("cleanup may detach dependency-free rows while retaining dependent rows in the same batch", () => {
  assert.ok(migration.includes("if v_attendance=0 and v_overtime=0 and v_payroll=0 and v_fingerprint=0 then"));
  assert.ok(migration.includes("'retained_with_dependencies'"));
  assert.ok(!migration.includes("if v_retained>0 then raise exception"));
});

test("cleanup remains soft-detach only and records per-row audit data", () => {
  assert.ok(migration.includes("set batch_id=null"));
  assert.ok(migration.includes("'batch_link_detached'"));
  assert.ok(migration.includes("'retained_with_dependencies'"));
  assert.ok(!migration.includes("delete from public.work_schedules"));
});

test("forward migration restores both PostgREST preview RPC signatures", () => {
  for (const snippet of [
    "create or replace function public.preview_cancelled_schedule_cleanup(p_batch_id uuid)",
    "create or replace function public.preview_cancelled_schedule_cleanup()",
    "grant execute on function public.preview_cancelled_schedule_cleanup(uuid) to authenticated",
    "notify pgrst, 'reload schema'",
    "auth.uid() is null or not public.is_hr_admin()"
  ]) {
    assert.ok(compatibilityMigration.includes(snippet), `missing compatibility behavior: ${snippet}`);
  }
  for (const table of ["work_schedules", "attendance_raw_logs", "attendance_records", "overtime_records", "payroll_details"]) {
    assert.ok(!compatibilityMigration.includes(`delete from public.${table}`), `unexpected deletion from ${table}`);
  }
});
