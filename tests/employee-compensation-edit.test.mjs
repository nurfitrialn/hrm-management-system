import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../components/payroll-management.tsx", import.meta.url), "utf8");

test("compensation table exposes edit action for existing compensation", () => {
  assert.match(source, /Pencil/);
  assert.match(source, /Edit<\\/button>/);
  assert.match(source, /setCompEditTarget\(displayComp\)/);
});

test("compensation edit updates the selected record instead of inserting a duplicate", () => {
  assert.match(source, /if\(compEditTarget\)[\s\S]*?from\("employee_compensation"\)\.update\(after\)\.eq\("id",compEditTarget\.id\)/);
});

test("compensation edit requires a reason and records an audit event", () => {
  assert.match(source, /if\(compEditTarget&&!compEditReason\.trim\(\)\)/);
  assert.match(source, /action:"UPDATE_EMPLOYEE_COMPENSATION"/);
  assert.match(source, /reason:compEditReason\.trim\(\)/);
});

test("compensation edit preserves effective date and blocks finalized payroll periods", () => {
  assert.match(source, /readOnly=\{!!compEditTarget\}/);
  assert.match(source, /\.in\("status",\["APPROVED","PAID","CLOSED"\]\)/);
  assert.match(source, /gunakan prosedur payroll adjustment untuk koreksi/);
});
