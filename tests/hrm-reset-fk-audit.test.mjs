import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync("supabase/migrations/091_hrm_full_transaction_reset.sql", "utf8");

test("reset deletes payroll approval children before payroll parents and blocks adjustments for reconciliation", () => {
  const approvals = sql.indexOf("delete from public.payroll_run_approvals");
  const runs = sql.indexOf("delete from public.payroll_runs");
  assert.ok(approvals > -1 && runs > -1);
  assert.ok(approvals < runs);
  assert.match(sql, /Payroll adjustments masih memiliki relasi antar-run/);
  assert.doesNotMatch(sql, /delete\\s+from\\s+public\\.payroll_adjustments\\b/i);
});

test("sickness rows are removed before attendance parents", () => {
  assert.ok(sql.indexOf("delete from public.sickness_records") < sql.indexOf("delete from public.attendance_records"));
});

test("fingerprint mapping and audit archives are preserved", () => {
  assert.doesNotMatch(sql, /delete\s+from\s+public\.(fingerprint_employee_mappings|audit_logs|cancelled_schedule_cleanup_audit|work_schedule_audit_logs)\b/i);
  assert.match(sql, /'fingerprint_employee_mappings',\(select count\(\*\) from public\.fingerprint_employee_mappings\)/);
});

test("payroll adjustment cycles are blocked from automatic reset", () => {
  assert.match(sql, /Payroll adjustments masih memiliki relasi antar-run/);
});

test("all delete statements remain explicitly scoped", () => {
  assert.doesNotMatch(sql, /delete\s+from\s+[\w.]+\s*;/i);
  assert.ok((sql.match(/delete\s+from\s+[\w.]+\s+where\s+[^;]+;/gi)||[]).length >= 20);
});
