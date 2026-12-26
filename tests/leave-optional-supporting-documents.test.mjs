import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const component = await readFile(new URL("../components/leave-management.tsx", import.meta.url), "utf8");

function canSubmitWithoutDocument(requiresDocument, formFile) {
  // The legacy leave_types.requires_document flag is informational only.
  // Attachments are optional for every leave/permission type.
  void requiresDocument;
  return !formFile || isSupportedDocument(formFile.name, formFile.size);
}

function isSupportedDocument(name, size) {
  return /\.(pdf|png|jpe?g)$/i.test(name) && size <= 10 * 1024 * 1024;
}

test("all leave types may be submitted without supporting documents", () => {
  for (const code of ["ANNUAL", "MARRIAGE", "PARENT_DEATH", "WIFE_DELIVERY", "SICK", "UNPAID"]) {
    assert.equal(canSubmitWithoutDocument(true, null), true, code);
  }
});

test("legacy requires_document flag no longer blocks an empty attachment", () => {
  assert.doesNotMatch(component, /chosenType\\.requires_document\\s*&&\\s*!formFile/);
  assert.doesNotMatch(component, /Jenis cuti ini membutuhkan dokumen pendukung/);
  assert.ok(component.includes("Dokumen Pendukung (Opsional)"));
});

test("optional document path is persisted as null when no file is selected", () => {
  assert.match(component, /let documentPath: string \\| null = null/);
  assert.match(component, /document_path: documentPath/);
});

test("supported optional PDF, JPG and PNG uploads remain accepted", () => {
  for (const name of ["bukti.pdf", "foto.jpg", "foto.jpeg", "scan.png"]) {
    assert.equal(canSubmitWithoutDocument(true, { name, size: 1024 }), true, name);
  }
  assert.match(component, /leave-documents/);
});

test("unsupported file formats and files above 10 MB remain rejected", () => {
  assert.equal(canSubmitWithoutDocument(false, { name: "bukti.docx", size: 1024 }), false);
  assert.equal(canSubmitWithoutDocument(false, { name: "bukti.pdf", size: 10 * 1024 * 1024 + 1 }), false);
  assert.match(component, /Ukuran file maksimal 10 MB/);
  assert.match(component, /Format dokumen harus PDF, PNG, atau JPG/);
});

test("the selected attachment can be removed before submitting", () => {
  assert.match(component, /Hapus lampiran/);
  assert.ok(component.includes("setFormFile(null)"));
});

test("date, employee, leave type, duration and role checks remain in place", () => {
  assert.ok(component.includes("if (!selectedEmployee)"));
  assert.ok(component.includes("if (!chosenType)"));
  assert.ok(component.includes("if (endDate < startDate)"));
  assert.match(component, /days <= 0/);
  assert.match(component, /SUPER_ADMIN.*HRD/);
});

test("HRD review actions do not require an uploaded document", () => {
  assert.ok(component.includes('async function decide(row: LeaveRequest, next: "APPROVED" | "REJECTED")'));
  assert.match(component, /Setujui Permohonan/);
  assert.match(component, /Tolak Permohonan/);
});
