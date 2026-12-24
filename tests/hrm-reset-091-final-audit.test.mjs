import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync("supabase/migrations/091_hrm_full_transaction_reset.sql", "utf8");
const execBody = sql.split("create or replace function public.execute_hrm_full_transaction_reset")[1] ?? "";

test("fingerprint mapping and audit archives are in preserve inventory, not delete inventory", () => {
  for (const table of ["fingerprint_employee_mappings","work_schedule_audit_logs","cancelled_schedule_cleanup_audit","audit_logs"]) {
    assert.match(sql, new RegExp("'" + table + "',\\(select count\\(\\*\\) from public\\." + table + "\\)"));
    assert.doesNotMatch(execBody, new RegExp("delete\\s+from\\s+public\\." + table + "\\b","i"));
  }
});

test("sickness records are deleted exactly once and before attendance records", () => {
  const sicknessDeletes = [...execBody.matchAll(/delete\s+from\s+public\.sickness_records\b/gi)];
  assert.equal(sicknessDeletes.length, 1);
  assert.ok(execBody.indexOf("delete from public.sickness_records") < execBody.indexOf("delete from public.attendance_records"));
});

test("schedule row counts are captured directly after each delete", () => {
  assert.match(execBody, /delete from public\.work_schedules where id is not null;\s*get diagnostics v_count\s*=\s*row_count;/i);
  assert.match(execBody, /delete from public\.work_schedule_batches where id is not null;\s*get diagnostics v_count\s*=\s*row_count;/i);
  assert.doesNotMatch(execBody, /get diagnostics v_count=row_count;[^\n]*work_schedule_audit_logs/i);
});

test("payroll adjustments block reset rather than being automatically deleted", () => {
  assert.match(sql, /Payroll adjustments masih memiliki relasi antar-run/);
  assert.doesNotMatch(execBody, /delete\s+from\s+public\.payroll_adjustments\b/i);
});

test("all delete statements are scoped and no unprotected core masters are deleted", () => {
  assert.doesNotMatch(sql, /delete\s+from\s+[\w.]+\s*;/i);
  assert.doesNotMatch(execBody, /delete\s+from\s+public\.(employees|employee_contracts|user_profiles|departments|positions|shifts|company_settings|company_payroll_policies|salary_components|fingerprint_employee_mappings|work_rule_settings|payroll_calculation_policy_versions|payroll_policy_effective_date_corrections)\b/i);
});
