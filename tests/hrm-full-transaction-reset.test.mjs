import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync("supabase/migrations/091_hrm_full_transaction_reset.sql", "utf8");
const page = readFileSync("app/settings/reset/page.tsx", "utf8");

test("full reset migration exposes read-only preview and guarded execute RPC", () => {
  assert.match(migration, /preview_hrm_full_transaction_reset\(\)/);
  assert.match(migration, /execute_hrm_full_transaction_reset\(p_confirmation text\)/);
  assert.match(migration, /v_role is distinct from 'SUPER_ADMIN'/);
  assert.match(migration, /RESET SELURUH TRANSAKSI HRM PT APP/);
});

test("employee and contract masters are inventory-preserved and not deleted", () => {
  assert.match(migration, /'employees',\(select count\(\*\) from public\.employees\)/);
  assert.match(migration, /'employee_contracts',\(select count\(\*\) from public\.employee_contracts\)/);
  assert.doesNotMatch(migration, /delete\s+from\s+public\.(employees|employee_contracts)\b/i);
  assert.doesNotMatch(migration, /delete\s+from\s+storage\.objects\b/i);
});

test("reset deletes are explicitly scoped and immutable payroll evidence blocks execution", () => {
  const deletes = migration.match(/delete\s+from\s+[\w.]+\s+where\s+[^;]+;/gi) ?? [];
  assert.ok(deletes.length >= 20, "expected explicit predicates on all delete statements");
  assert.doesNotMatch(migration, /delete\s+from\s+[\w.]+\s*;/i);
  assert.match(migration, /payment_reference/);
  assert.match(migration, /status in \('APPROVED','PAID','CLOSED'\)/);
});

test("reset screen invokes preview RPC and surfaces underlying Supabase errors", () => {
  assert.match(page, /rpc\(\s*"preview_hrm_full_transaction_reset"/);
  assert.match(page, /describeError\(cause\)/);
  assert.match(page, /candidate\.read_only === true/);
  assert.match(page, /candidate\.can_execute === "boolean"/);
  assert.match(page, /Verifikasi akses gagal:/);
});

test("reset screen keeps execute gated on a valid preview and empty blockers", () => {
  assert.match(page, /rpc\(\s*"execute_hrm_full_transaction_reset"/);
  assert.match(page, /!preview\?\.can_execute/);
  assert.match(page, /!!preview\.blockers\?\.length/);
});

test("reset screen never offers employees/contracts as delete scopes", () => {
  assert.doesNotMatch(page, /key:\s*["']employees["']/);
  assert.doesNotMatch(page, /key:\s*["']contracts["']/);
});
