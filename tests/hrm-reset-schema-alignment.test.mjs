import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync("supabase/migrations/093_hrm_reset_schema_alignment.sql", "utf8");

test("reset preview does not reference the absent legacy deductions relation", () => {
  assert.doesNotMatch(sql, /payroll_other_deductions/i);
  assert.match(sql, /'employee_salary_components',count\(\*\) from public\.employee_salary_components/);
});

test("reset still includes payroll adjustments and finalized payroll evidence", () => {
  assert.match(sql, /'payroll_adjustments',count\(\*\) from public\.payroll_adjustments/);
  assert.match(sql, /'payroll_runs',count\(\*\) from public\.payroll_runs/);
  assert.match(sql, /'payroll_periods',count\(\*\) from public\.payroll_periods/);
  assert.match(sql, /'blockers','\[\]'::jsonb/);
});

test("execute does not delete employee or contract master data", () => {
  assert.doesNotMatch(sql, /delete\s+from\s+public\.(employees|employee_contracts|user_profiles|departments|positions|shifts|company_settings|company_payroll_policies|salary_components)\b/i);
  assert.match(sql, /delete from public\.employee_salary_components/);
});

test("migration installation does not execute the reset", () => {
  assert.doesNotMatch(sql, /\btruncate\s+/i);
  assert.doesNotMatch(sql, /select\s+public\.execute_hrm_full_transaction_reset/i);
});
