import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const component = await readFile(new URL("../components/overtime-management.tsx", import.meta.url), "utf8");

// Same policy function used by the overtime UI: under 30 minutes is zero;
// every additional 30-minute threshold rounds to the next whole hour.
function roundedOvertimeMinutes(rawMinutes) {
  return rawMinutes < 30 ? 0 : Math.floor((rawMinutes + 30) / 60) * 60;
}

function validateApproval(actualMinutes, approvedHours) {
  if (!Number.isInteger(approvedHours) || approvedHours < 1 || approvedHours > 24) {
    return { valid: false, reason: "invalid-hours" };
  }
  const maxApprovedMinutes = roundedOvertimeMinutes(actualMinutes);
  if (maxApprovedMinutes <= 0) return { valid: false, reason: "zero-rounded-duration" };
  if (approvedHours * 60 > maxApprovedMinutes) return { valid: false, reason: "exceeds-rounded-duration" };
  return { valid: true, approvedMinutes: approvedHours * 60 };
}

test("rounding follows PT APP thresholds", () => {
  for (const [actual, expected] of [[29,0],[30,60],[89,60],[90,120],[140,120],[149,120],[150,180],[174,180],[210,240]]) {
    assert.equal(roundedOvertimeMinutes(actual), expected, `${actual} minutes`);
  }
});

test("approval equal to rounded duration is accepted", () => {
  assert.deepEqual(validateApproval(174, 3), { valid: true, approvedMinutes: 180 });
});

test("approval below rounded duration is accepted", () => {
  assert.deepEqual(validateApproval(174, 2), { valid: true, approvedMinutes: 120 });
});

test("approval above rounded duration is rejected", () => {
  assert.equal(validateApproval(174, 4).reason, "exceeds-rounded-duration");
});

test("zero rounded duration cannot be approved", () => {
  assert.equal(validateApproval(29, 1).reason, "zero-rounded-duration");
});

test("approval input must be an integer from 1 to 24", () => {
  for (const hours of [0, -1, 1.5, 24.5, 25]) {
    assert.equal(validateApproval(600, hours).reason, "invalid-hours");
  }
});

test("fingerprint decision compares approval against rounded minutes", () => {
  assert.match(component, /const maxApprovedMinutes = roundedOvertimeMinutes\(actualMinutes\)/);
  assert.match(component, /approvedMinutes > maxApprovedMinutes/);
});

test("manual overtime validation also uses rounded PT APP minutes", () => {
  assert.match(component, /const maxApprovedMinutes = roundedOvertimeMinutes\(actualMinutes\)/);
  assert.match(component, /mins > maxApprovedMinutes/);
});

test("payroll preview overtime resolver includes APPROVED and PAID but excludes PENDING", async () => {
  const payroll = await readFile(new URL("../lib/payroll-calculation.mjs", import.meta.url), "utf8");
  assert.match(payroll, /!\["APPROVED", "PAID"\]\.includes\(String\(row\?\.status \|\| ""\)\.toUpperCase\(\)\)/);
  assert.match(payroll, /Number\(row\?\.approved_minutes\)/);
});
