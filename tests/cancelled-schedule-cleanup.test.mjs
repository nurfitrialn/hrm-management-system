import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../supabase/migrations/089_cancelled_schedule_fingerprint_cleanup.sql", import.meta.url), "utf8").toLowerCase();
const compatibilityMigration = readFileSync(new URL("../supabase/migrations/090_restore_cancelled_schedule_preview_rpc_signature.sql", import.meta.url), "utf8").toLowerCase();

test("cleanup provides a read-only preview with batch, schedule and dependency counts", () => {
  assert.match(migration, /preview_cancelled_schedule_cleanup/);
  assert.match(migration, /cancelled_batch_count/);
  assert.match(migration, /safe_to_detach_count/);
  assert.match(migration, /retained_with_dependencies_count/);
  assert.match(migration, /attendance_dependency_count/);
  assert.match(migration, /overtime_dependency_count/);
  assert.match(migration, /payroll_dependency_count/);
  assert.match(migration, /fingerprint_overtime_source_count/);
  assert.equal(migration.includes("\\\\n    'fingerprint_overtime_source_count'"), false);
});

test("cleanup detaches only dependency-free schedule batch links", () => {
  assert.match(migration, /v_attendance=0 and v_overtime=0 and v_payroll=0 and v_fingerprint=0/);
  assert.match(migration, /set batch_id=null/);
  assert.doesNotMatch(migration, /delete from public\\.work_schedules/);
  assert.doesNotMatch(migration, /delete from public\\.work_schedule_batches/);
});

test("cleanup protects attendance, overtime and payroll dependencies", () => {
  assert.match(migration, /public\\.attendance_records/);
  assert.match(migration, /public\\.overtime_records/);
  assert.match(migration, /public\\.payroll_details/);
  assert.match(migration, /retained_with_dependencies/);
});

test("cleanup never deletes raw fingerprint logs or attendance/payroll transactions", () => {
  assert.doesNotMatch(migration, /delete from public\\.attendance_raw_logs/);
  assert.doesNotMatch(migration, /delete from public\\.attendance_records/);
  assert.doesNotMatch(migration, /delete from public\\.overtime_records/);
  assert.doesNotMatch(migration, /delete from public\\.payroll_details/);
  assert.match(migration, /fingerprint_raw_logs_deleted',0/);
});

test("cleanup records row-level and operation audit evidence", () => {
  assert.match(migration, /cancelled_schedule_cleanup_audit/);
  assert.match(migration, /cancelled_schedule_batch_cleanup/);
  assert.match(migration, /actor_id/);
});

test("cleanup requires HRD/SUPER_ADMIN authorization for preview and execute", () => {
  assert.equal((migration.match(/not public\\.is_hr_admin\\(\\)/g)||[]).length,2);
  assert.match(migration, /revoke all on function public\\.execute_cancelled_schedule_cleanup/);
});

test("per-batch preview accepts an optional batch id and scopes all aggregates", () => {
  assert.ok(migration.includes("preview_cancelled_schedule_cleanup(p_batch_id uuid)"));
  assert.ok(migration.includes("ws.batch_id=p_batch_id"));
  assert.ok(migration.includes("'scope_batch_id',p_batch_id"));
  assert.ok(migration.includes("safe_counts as"));
  assert.ok(migration.includes("retained_counts as"));
  assert.ok(migration.includes("execute_cancelled_schedule_cleanup(p_batch_ids uuid[]"));
});

test("cleanup may detach dependency-free rows while retaining dependent rows in the same batch", () => {
  assert.ok(migration.includes("if v_attendance=0 and v_overtime=0 and v_payroll=0 and v_fingerprint=0 then"));
  assert.ok(migration.includes("'retained_with_dependencies'"));
  assert.doesNotMatch(migration, /if v_retained>0 then\\s+raise exception/);
});

test("cleanup remains soft-detach only and records per-row audit data", () => {
  assert.ok(migration.includes("set batch_id=null"));
  assert.ok(migration.includes("'batch_link_detached'"));
  assert.ok(migration.includes("'retained_with_dependencies'"));
  assert.doesNotMatch(migration, /delete from public\\.work_schedules/);
});

test("forward migration restores both PostgREST preview RPC signatures", () => {
  assert.match(compatibilityMigration, /create or replace function public\\.preview_cancelled_schedule_cleanup\\(p_batch_id uuid\\)/);
  assert.match(compatibilityMigration, /create or replace function public\\.preview_cancelled_schedule_cleanup\\(\\)/);
  assert.match(compatibilityMigration, /grant execute on function public\\.preview_cancelled_schedule_cleanup\\(uuid\\) to authenticated/);
  assert.match(compatibilityMigration, /notify pgrst, 'reload schema'/);
  assert.match(compatibilityMigration, /auth\\.uid\\(\\) is null or not public\\.is_hr_admin\\(\\)/);
  assert.doesNotMatch(compatibilityMigration, /delete from public\\.(work_schedules|attendance_raw_logs|attendance_records|overtime_records|payroll_details)/);
});
