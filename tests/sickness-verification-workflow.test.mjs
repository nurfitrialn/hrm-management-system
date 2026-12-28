import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const ui = readFileSync(new URL("../components/sickness-management.tsx", import.meta.url), "utf8");
const migration = readFileSync(new URL("../supabase/migrations/095_sickness_verification_approval_workflow.sql", import.meta.url), "utf8");
const attendance = readFileSync(new URL("../components/attendance-daily.tsx", import.meta.url), "utf8");
const payroll = readFileSync(new URL("../components/payroll-management.tsx", import.meta.url), "utf8");

test("new sickness records start pending verification and remain unapproved", () => {
  assert.ok(ui.includes('verification_status:"PENDING_VERIFICATION"'));
  assert.ok(ui.includes('approval_status:"NOT_SUBMITTED"'));
  assert.ok(ui.includes('is_approved:false'));
});

test("verification, submission and final approval are distinct database actions", () => {
  assert.ok(migration.includes("verify_sickness_record"));
  assert.ok(migration.includes("submit_sickness_for_approval"));
  assert.ok(migration.includes("decide_sickness_approval"));
  assert.ok(migration.includes("v_role<>'SUPER_ADMIN'"));
  assert.ok(migration.includes("v_row.verification_status<>'VERIFIED'"));
});

test("only final approval turns on the legacy is_approved flag", () => {
  const approveStart = migration.indexOf("if p_decision='APPROVED' then");
  const rejectStart = migration.indexOf("elsif p_decision='REJECTED' then");
  const approvalBlock = migration.slice(approveStart, rejectStart);
  assert.ok(approvalBlock.includes("is_approved=true"));
  const submitStart = migration.indexOf("create or replace function public.submit_sickness_for_approval");
  const submitEnd = migration.indexOf("create or replace function public.decide_sickness_approval");
  assert.ok(!migration.slice(submitStart, submitEnd).includes("is_approved=true"));
});

test("attendance and payroll continue to consume only approved sickness records", () => {
  assert.ok(attendance.includes('.eq("is_approved",true)'));
  assert.ok(payroll.includes('.eq("is_approved",true)'));
});

test("workflow history is persisted and readable only by HR roles", () => {
  assert.ok(migration.includes("sickness_workflow_logs"));
  assert.ok(migration.includes("sickness_workflow_logs_read_hr"));
  assert.ok(ui.includes('from("sickness_workflow_logs")'));
});

test("UI provides separate workflow tabs and actions", () => {
  for (const label of ["Semua Catatan", "Menunggu Verifikasi", "Terverifikasi", "Menunggu Persetujuan", "Disetujui", "Ditolak"]) {
    assert.ok(ui.includes(label));
  }
  assert.ok(ui.includes('openWorkflow(row,"VERIFY")'));
  assert.ok(ui.includes('openWorkflow(row,"SUBMIT")'));
  assert.ok(ui.includes('openWorkflow(row,"APPROVE")'));
});

test("direct edit and deletion are restricted after verification/submission/final approval", () => {
  assert.ok(ui.includes('row.verification_status==="VERIFIED"'));
  assert.ok(ui.includes('row.approval_status==="PENDING_APPROVAL"'));
  assert.ok(migration.includes("trg_guard_sickness_workflow_mutation"));
});


test("approved/paid correction requests keep the source record unchanged and preserve an immutable proposal", () => {
  const correctionMigration = readFileSync(new URL("../supabase/migrations/096_sickness_approved_paid_correction_requests.sql", import.meta.url), "utf8");
  assert.ok(correctionMigration.includes("sickness_correction_requests"));
  assert.ok(correctionMigration.includes("before_data"));
  assert.ok(correctionMigration.includes("proposed_data"));
  assert.ok(correctionMigration.includes("requires_payroll_adjustment"));
  assert.ok(correctionMigration.includes("request_sickness_record_correction"));
  assert.ok(correctionMigration.includes("record_unchanged',true"));
  assert.ok(correctionMigration.includes("prevent_sickness_correction_request_mutation"));
});


test("cancellation migration adds explicit immutable-history action types and separate cancellation records", () => {
 const cancellationMigration=readFileSync(new URL("../supabase/migrations/097_sickness_cancellation_and_reinput.sql",import.meta.url),"utf8");
 assert.ok(cancellationMigration.includes("sickness_correction_request_cancellations"));
 assert.ok(cancellationMigration.includes("cancel_sickness_correction_request"));
 assert.ok(cancellationMigration.includes("void_paid_sickness_record"));
 assert.ok(cancellationMigration.includes("CORRECTION_REQUEST_CANCELLED"));
 assert.ok(cancellationMigration.includes("SICKNESS_RECORD_VOIDED"));
 assert.ok(cancellationMigration.includes("payroll final"));
 assert.ok(!/delete\s+from\s+public\.sickness_records/i.test(cancellationMigration));
});
