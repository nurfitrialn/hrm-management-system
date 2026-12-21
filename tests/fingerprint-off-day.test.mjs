import test from "node:test";
import assert from "node:assert/strict";
import { classifyFingerprintDay } from "../lib/fingerprint-off-day.mjs";

test("scheduled date with fingerprint is not an OFF candidate", () => {
  const result = classifyFingerprintDay("SCHEDULED", 2);
  assert.equal(result.status, "SCHEDULED_WITH_FINGERPRINT");
  assert.equal(result.hasFingerprint, true);
  assert.equal(result.canReviewAsOff, false);
});

test("scheduled date without fingerprint is reviewable but never auto-approved", () => {
  const result = classifyFingerprintDay("SCHEDULED", 0);
  assert.equal(result.status, "MISSING_FINGERPRINT");
  assert.equal(result.canReviewAsOff, true);
});

test("existing DAY_OFF remains OFF and is not a new candidate", () => {
  assert.equal(classifyFingerprintDay("DAY_OFF", 0).status, "OFF");
  assert.equal(classifyFingerprintDay("DAY_OFF", 0).canReviewAsOff, false);
});

test("fingerprint on DAY_OFF is surfaced as work on an OFF date", () => {
  assert.equal(classifyFingerprintDay("DAY_OFF", 1).status, "OFF_WORKED");
});

test("HOLIDAY is not an OFF candidate and fingerprint is separately flagged", () => {
  assert.equal(classifyFingerprintDay("HOLIDAY", 0).status, "HOLIDAY");
  assert.equal(classifyFingerprintDay("HOLIDAY", 1).status, "HOLIDAY_WORKED");
  assert.equal(classifyFingerprintDay("HOLIDAY", 1).canReviewAsOff, false);
});

test("a date without a schedule is never inferred to be OFF", () => {
  assert.equal(classifyFingerprintDay(null, 0).status, "UNASSIGNED");
  assert.equal(classifyFingerprintDay(null, 0).canReviewAsOff, false);
});

test("HRD decisions are retained as final review states", () => {
  assert.equal(classifyFingerprintDay("DAY_OFF", 0, "APPROVED").status, "APPROVED_OFF");
  assert.equal(classifyFingerprintDay("SCHEDULED", 0, "REJECTED").status, "REJECTED_OFF");
});

test("invalid fingerprint counts are treated as zero safely", () => {
  assert.equal(classifyFingerprintDay("SCHEDULED", "invalid").status, "MISSING_FINGERPRINT");
});
