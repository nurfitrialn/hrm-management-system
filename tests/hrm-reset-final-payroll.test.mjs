import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync("supabase/migrations/092_hrm_reset_include_final_payroll.sql", "utf8");

test("preview includes finalized payroll, payment evidence and adjustment rows in delete inventory", () => {
  assert.match(sql, /'payroll_adjustments',count\(\*\) from public\.payroll_adjustments/);
  assert.match(sql, /'payroll_runs',count\(\*\) from public\.payroll_runs/);
  assert.match(sql, /'payroll_periods',count\(\*\) from public\.payroll_periods/);
  assert.match(sql, /'blockers','\[\]'::jsonb/);
  assert.match(sql, /'can_execute',true/);
});

test("preview and execute remain SUPER_ADMIN and exact-phrase guarded", () => {
  assert.match(sql, /v_role is distinct from 'SUPER_ADMIN'/);
  assert.match(sql, /RESET SELURUH TRANSAKSI HRM PT APP/);
  assert.match(sql, /pg_advisory_xact_lock/);
});

test("reset deletes payroll adjustments and payroll runs in FK-safe order", () => {
  assert.match(sql, /delete from public\.payroll_adjustments/);
  assert.match(sql, /child\.adjustment_of_run_id=p\.id/);
  assert.match(sql, /payroll_runs melingkar/);
  assert.match(sql, /delete from public\.payroll_periods/);
});

test("protected payroll triggers bypass only inside transaction-local reset mode", () => {
  assert.match(sql, /set_config\('app\.hrm_full_transaction_reset','on',true\)/);
  assert.match(sql, /current_setting\('app\.hrm_full_transaction_reset',true\)='on'/);
  assert.match(sql, /Riwayat persetujuan payroll bersifat permanen/);
});

test("employees, contracts, contract files, account and system masters are never deleted", () => {
  assert.match(sql, /'employees',\(select count\(\*\) from public\.employees\)/);
  assert.match(sql, /'employee_contracts',\(select count\(\*\) from public\.employee_contracts\)/);
  assert.match(sql, /'contract_documents',\(select count\(\*\) from storage\.objects/);
  assert.doesNotMatch(sql, /delete\s+from\s+public\.(employees|employee_contracts|user_profiles|departments|positions|shifts|company_settings|company_payroll_policies|salary_components|fingerprint_employee_mappings)\b/i);
  assert.doesNotMatch(sql, /delete\s+from\s+storage\.objects\b/i);
});

test("migration install does not execute reset or truncate tables", () => {
  assert.doesNotMatch(sql, /\btruncate\s+/i);
  assert.doesNotMatch(sql, /select\s+public\.execute_hrm_full_transaction_reset/i);
});
