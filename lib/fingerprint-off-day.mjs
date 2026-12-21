export function classifyFingerprintDay(scheduleStatus, scanCount, reviewStatus = null) {
  const count = Number.isFinite(Number(scanCount)) ? Math.max(0, Number(scanCount)) : 0;
  const review = String(reviewStatus || "").toUpperCase();
  const schedule = String(scheduleStatus || "UNASSIGNED").toUpperCase();

  if (review === "APPROVED") return { status: "APPROVED_OFF", hasFingerprint: count > 0, canReviewAsOff: false };
  if (review === "REJECTED") return { status: "REJECTED_OFF", hasFingerprint: count > 0, canReviewAsOff: false };

  if (schedule === "SCHEDULED") {
    return count > 0
      ? { status: "SCHEDULED_WITH_FINGERPRINT", hasFingerprint: true, canReviewAsOff: false }
      : { status: "MISSING_FINGERPRINT", hasFingerprint: false, canReviewAsOff: true };
  }
  if (schedule === "DAY_OFF") {
    return { status: count > 0 ? "OFF_WORKED" : "OFF", hasFingerprint: count > 0, canReviewAsOff: false };
  }
  if (schedule === "HOLIDAY") {
    return { status: count > 0 ? "HOLIDAY_WORKED" : "HOLIDAY", hasFingerprint: count > 0, canReviewAsOff: false };
  }
  return { status: count > 0 ? "UNSCHEDULED_WITH_FINGERPRINT" : "UNASSIGNED", hasFingerprint: count > 0, canReviewAsOff: false };
}
