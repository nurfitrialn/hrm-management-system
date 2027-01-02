import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const component = await readFile(new URL("../components/leave-management.tsx", import.meta.url), "utf8");
const migration = await readFile(new URL("../supabase/migrations/095_annual_leave_balances_delete_permission.sql", import.meta.url), "utf8");

test("annual leave entitlement values are formatted without unnecessary trailing decimals", () => {
  assert.match(component, /formatLeaveDays/);
  assert.doesNotMatch(component, /\.toFixed\(2\)/);
});

test("annual leave adjustment uses searchable employee lookup by name and NPK", () => {
  assert.match(component, /adjustEmployeeSearch/);
  assert.match(component, /eligibleEmployees\.filter\(e => \(e\.npk \+ " " \+ e\.full_name\)/);
  assert.match(component, /Cari Karyawan \(Nama\/NPK\)/);
  assert.match(component, /selectedAdjustEmployee\.position\?\.name/);
});

test("annual leave entitlement supports direct edit with audit reason", () => {
  assert.match(component, /adjustMode === "EDIT" \? amount/);
  assert.match(component, /EDIT_ANNUAL_LEAVE_ENTITLEMENT/);
  assert.match(component, /Hak Cuti Baru/);
  assert.match(component, /adjustReason\.trim\(\)/);
});

test("annual leave balance deletion preserves active and approved leave history", () => {
  assert.match(component, /DELETE_ANNUAL_LEAVE_ENTITLEMENT/);
  assert.match(component, /leave_requests/);
  assert.match(component, /\["SUBMITTED", "APPROVED"\]/);
  assert.match(component, /leave_balances"\)\.delete\(\)/);
});

test("delete SQL privilege is granted only alongside existing RLS authorization", () => {
  assert.match(migration, /grant delete on table public\.leave_balances to authenticated/i);
  assert.doesNotMatch(migration, /disable row level security/i);
});
