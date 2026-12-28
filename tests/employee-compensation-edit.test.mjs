import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../components/payroll-management.tsx", import.meta.url), "utf8");

test("compensation table exposes edit action for existing compensation", () => {
  assert.ok(source.includes("Pencil"), "edit icon is imported");
  assert.ok(source.includes("Edit</button>"), "edit button is rendered");
  assert.ok(source.includes("setCompEditTarget(displayComp)"), "edit targets selected compensation");
});

test("compensation edit updates the selected record instead of inserting a duplicate", () => {
  assert.ok(source.includes('from("employee_compensation").update(after).eq("id",compEditTarget.id)'));
});

test("compensation edit requires a reason and records an audit event", () => {
  assert.ok(source.includes("if(compEditTarget&&!compEditReason.trim())"));
  assert.ok(source.includes('action:"UPDATE_EMPLOYEE_COMPENSATION"'));
  assert.ok(source.includes("reason:compEditReason.trim()"));
});

test("compensation edit preserves effective date and blocks finalized payroll periods", () => {
  assert.ok(source.includes("readOnly={!!compEditTarget}"));
  assert.ok(source.includes('.in("status",["APPROVED","PAID","CLOSED"])'));
  assert.ok(source.includes("gunakan prosedur payroll adjustment untuk koreksi"));
});
