import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const component = await readFile(new URL("../components/leave-management.tsx", import.meta.url), "utf8");
const migration = await readFile(new URL("../supabase/migrations/001_initial_schema.sql", import.meta.url), "utf8");

test("annual leave management reuses existing leave_balances table and annual leave type", () => {
  assert.match(migration, /create table if not exists public\.leave_balances/);
  assert.match(migration, /unique \(employee_id, leave_type_id, entitlement_year\)/);
  assert.match(migration, /\('ANNUAL','Cuti Tahunan',12/);
  assert.match(component, /from\("leave_balances"\)/);
  assert.match(component, /t\.code === "ANNUAL"/);
});

test("leave module exposes request, entitlement and history tabs", () => {
  assert.match(component, /Daftar Permohonan/);
  assert.match(component, /Jatah Cuti Tahunan/);
  assert.match(component, /Riwayat Cuti/);
});

test("annual entitlement view shows entitlement, used, pending and remaining balances", () => {
  for (const field of ["entitled_days", "used_days", "pendingDays", "remaining"]) {
    assert.ok(component.includes(field), field);
  }
  assert.match(component, /Belum Berhak/);
  assert.match(component, /Belum Diatur/);
});

test("annual leave approval checks balance before applying usage", () => {
  assert.match(component, /Saldo cuti tidak mencukupi/);
  assert.match(component, /alreadyUsed \+ Number\(row\.requested_days\)/);
  assert.match(component, /eq\("status", "SUBMITTED"\)\.select\("id"\)/);
});

test("non-annual leave does not use annual leave balance", () => {
  assert.match(component, /next === "APPROVED" && row\.leave_type\?\.code === "ANNUAL"/);
  assert.match(component, /else \{/);
});

test("pending leave requests are displayed separately from used balance", () => {
  assert.match(component, /r\.status === "SUBMITTED"/);
  assert.match(component, /Menunggu/);
});

test("HR adjustment requires amount and reason and checks authorization", () => {
  assert.match(component, /adjustReason\.trim\(\)/);
  assert.match(component, /SUPER_ADMIN.*HRD/);
  assert.match(component, /ADJUST_ANNUAL_LEAVE_ENTITLEMENT/);
  assert.match(component, /audit_logs/);
});

test("supporting documents remain optional", () => {
  assert.match(component, /Dokumen Pendukung \(Opsional\)/);
  assert.match(component, /let documentPath: string \| null = null/);
});

test("employee identity and existing leave decision flow remain in the module", () => {
  assert.match(component, /NPK/);
  assert.match(component, /async function decide/);
  assert.match(component, /Setujui Permohonan/);
  assert.match(component, /Tolak Permohonan/);
});
