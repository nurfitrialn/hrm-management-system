import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../supabase/migrations/094_annual_leave_balances_table_permissions.sql", import.meta.url), "utf8");
const rls = await readFile(new URL("../supabase/migrations/002_role_based_rls.sql", import.meta.url), "utf8");

test("annual leave balance SQL privileges are granted to authenticated without bypassing RLS", () => {
  assert.match(migration, /grant select, insert, update on table public\.leave_balances to authenticated/i);
  assert.match(migration, /alter table public\.leave_balances enable row level security/i);
  assert.match(rls, /create policy "leave_balances_read_scoped"[\s\S]*?using \(public\.is_hr_admin\(\) or employee_id = public\.current_employee_id\(\)\)/i);
  assert.match(rls, /create policy "leave_balances_manage_hr"[\s\S]*?using \(public\.is_hr_admin\(\)\) with check \(public\.is_hr_admin\(\)\)/i);
});

test("annual leave adjustment can insert its audit event under the existing actor policy", () => {
  assert.match(migration, /grant insert on table public\.audit_logs to authenticated/i);
  assert.match(rls, /create policy "audit_logs_insert_authenticated"[\s\S]*?with check \(actor_id = auth\.uid\(\)\)/i);
  assert.doesNotMatch(migration, /grant\s+all\s+on\s+table\s+public\.leave_balances/i);
  assert.doesNotMatch(migration, /grant\s+delete\s+on\s+table\s+public\.leave_balances/i);
});

test("permission migration does not alter or delete leave balance records", () => {
  assert.doesNotMatch(migration, /\b(insert\s+into|update\s+public\.leave_balances|delete\s+from)\b/i);
});
