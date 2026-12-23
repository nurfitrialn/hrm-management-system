import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync(new URL("../supabase/migrations/084_bulk_employee_excel_import.sql", import.meta.url), "utf8").toLowerCase();

test("bulk employee import RPC is transactional, security definer and role guarded", () => {
  assert.match(sql, /create or replace function public\.bulk_import_employees_from_excel/);
  assert.match(sql, /security definer/);
  assert.match(sql, /auth\.uid\(\)/);
  assert.match(sql, /'super_admin','hrd'/);
});

test("bulk employee import locks existing NPK records and rejects duplicate NPK in file", () => {
  assert.match(sql, /for update/);
  assert.match(sql, /v_npk = any\(v_seen\)/);
  assert.match(sql, /npk duplikat ditemukan/);
});

test("bulk employee update uses an allowlist and only updates selected fields", () => {
  assert.match(sql, /v_allowed_fields/);
  assert.match(sql, /'position_id'/);
  assert.match(sql, /department_id = case when 'department_id' = any\(v_changed_fields\)/);
  assert.match(sql, /position_id = case when 'position_id' = any\(v_changed_fields\)/);
});

test("bulk employee import audits before and after values for inserts and updates", () => {
  assert.equal((sql.match(/insert into public\.audit_logs/g) || []).length, 2);
  assert.match(sql, /'bulk_employee_import_update'/);
  assert.match(sql, /'bulk_employee_import_insert'/);
  assert.match(sql, /before_data,after_data/);
});

test("migration never deletes or recreates existing employee rows", () => {
  assert.doesNotMatch(sql, /delete\s+from\s+public\.employees/);
  assert.match(sql, /update public\.employees e set/);
  assert.match(sql, /insert into public\.employees as inserted_employee/);
});

test("RPC is executable by authenticated users only, with explicit public revoke", () => {
  assert.match(sql, /revoke all on function public\.bulk_import_employees_from_excel/);
  assert.match(sql, /grant execute on function public\.bulk_import_employees_from_excel.*to authenticated/);
});
