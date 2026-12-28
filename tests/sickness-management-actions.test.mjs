import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../components/sickness-management.tsx", import.meta.url), "utf8");

test("sickness table provides Edit and Delete actions", () => {
  assert.ok(source.includes("<Pencil size={14}/>"));
  assert.ok(source.includes("<Trash2 size={14}/>"));
  assert.ok(source.includes("startEdit(row)"));
  assert.ok(source.includes("setDeleteTarget(row)"));
});

test("edit form preloads existing record and preserves existing document without replacement", () => {
  assert.ok(source.includes("setEmployeeId(row.employee_id)"));
  assert.ok(source.includes("setSickDate(row.sick_date)"));
  assert.ok(source.includes("setDiagnosis(row.diagnosis_note||\"\")"));
  assert.ok(source.includes("required={!editingRow}"));
  assert.ok(source.includes("editingRow?.document_path"));
});

test("editing updates the existing sickness record and leaves approval/payment fields unchanged", () => {
  assert.ok(source.includes('from("sickness_records").update(payload).eq("id",editingRow.id)'));
  assert.ok(source.includes('eq("is_approved",false).eq("verification_status","PENDING_VERIFICATION").in("approval_status",["NOT_SUBMITTED","REJECTED","RETURNED"]).neq("payment_status","PAID")'));
  assert.ok(source.includes('action:"UPDATE_SICKNESS_RECORD"'));
});

test("delete requires confirmation, checks final payroll and writes audit before deleting", () => {
  assert.ok(source.includes("Konfirmasi Hapus Catatan Sakit"));
  assert.ok(source.includes('in("status",["APPROVED","PAID","CLOSED"])'));
  assert.ok(source.includes('action:"DELETE_SICKNESS_RECORD"'));
  assert.ok(source.includes('from("sickness_records").delete()'));
  assert.ok(source.indexOf('action:"DELETE_SICKNESS_RECORD"') < source.indexOf('from("sickness_records").delete()'));
});

test("approved or paid sickness records cannot be edited or deleted", () => {
  assert.ok(source.includes('editingRow&&(editingRow.is_approved||editingRow.payment_status==="PAID"||editingRow.verification_status==="VERIFIED"||editingRow.approval_status==="PENDING_APPROVAL"||editingRow.approval_status==="APPROVED")'));
  assert.ok(source.includes('row.is_approved||row.payment_status==="PAID"||row.verification_status==="VERIFIED"||row.approval_status==="PENDING_APPROVAL"||row.approval_status==="APPROVED"'));
});


test("approved and paid sickness rows offer a correction-request action", () => {
  assert.ok(source.includes("Ajukan Koreksi"));
  assert.ok(source.includes('db.rpc("request_sickness_record_correction"'));
  assert.ok(source.includes("Alasan koreksi"));
  assert.ok(source.includes("setCorrectionTarget(row)"));
});

test("approved sickness correction proposals have a dedicated tab and are loaded from the correction request table", () => {
  assert.ok(source.includes('"CORRECTION_REQUESTS"'));
  assert.ok(source.includes('from("sickness_correction_requests")'));
  assert.ok(source.includes('proposed_data'));
  assert.ok(source.includes('Pengajuan Koreksi Catatan Sakit'));
  assert.ok(/tanggal/i.test(source));
});

test("correction proposals never mutate the active sickness record from the correction list", () => {
  const correctionListStart = source.indexOf("async function openCorrectionRequests()");
  const correctionListEnd = source.indexOf("async function decide(", correctionListStart);
  const correctionList = source.slice(correctionListStart, correctionListEnd);
  assert.ok(correctionList.includes('from("sickness_correction_requests")'));
  assert.ok(!correctionList.includes('from("sickness_records").update'));
  assert.ok(!correctionList.includes('from("sickness_records").delete'));
});

test("correction list is independent from the current month's source record list", () => {
  assert.ok(source.includes("filteredCorrectionRequests"));
  assert.ok(source.includes("inSelectedMonth"));
  assert.ok(source.includes("matchesSearch"));
});

test("correction request identities are fetched independently of the selected month rows", () => {
  const start = source.indexOf("async function openCorrectionRequests()");
  const end = source.indexOf("async function decide(", start);
  const loader = source.slice(start, end);
  assert.ok(loader.includes('from("sickness_records").select("id,employee_id")'));
  assert.ok(loader.includes('from("employees").select("id,npk,full_name")'));
  assert.ok(loader.includes("employee_name:employee?.full_name"));
});


test("paid approved sickness record uses an administrative void action rather than hard delete", () => {
  const migration = readFileSync(new URL("../supabase/migrations/097_sickness_cancellation_and_reinput.sql", import.meta.url), "utf8");
  assert.ok(source.includes('db.rpc("void_paid_sickness_record"'));
  assert.ok(source.includes("Batalkan"));
  assert.ok(migration.includes("SICKNESS_RECORD_VOIDED"));
  assert.ok(migration.includes("'payment_status',v_row.payment_status"));
  assert.ok(!/delete\\s+from\\s+public\\.sickness_records/i.test(migration));
});

test("active correction requests can be cancelled through an audited RPC without mutating immutable request rows", () => {
  const migration = readFileSync(new URL("../supabase/migrations/097_sickness_cancellation_and_reinput.sql", import.meta.url), "utf8");
  assert.ok(source.includes('db.rpc("cancel_sickness_correction_request"'));
  assert.ok(source.includes("Batalkan Pengajuan"));
  assert.ok(migration.includes("CORRECTION_REQUEST_CANCELLED"));
  assert.ok(migration.includes("sickness_correction_request_cancellations"));
  const start=source.indexOf("async function openCorrectionRequests()");
  const end=source.indexOf("const filteredCorrectionRequests",start);
  assert.ok(!source.slice(start,end).includes('from("sickness_correction_requests").update'));
  assert.ok(!source.slice(start,end).includes('from("sickness_correction_requests").delete'));
});

test("paid sickness void action is restricted to rows already approved or paid", () => {
  assert.ok(source.includes('row.approval_status==="APPROVED"||row.is_approved'));
  assert.ok(source.includes("void_paid_sickness_record"));
});
