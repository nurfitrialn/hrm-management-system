declare module "@/lib/fingerprint-off-day.mjs" {
  export type FingerprintDayStatus =
    | "APPROVED_OFF" | "REJECTED_OFF" | "SCHEDULED_WITH_FINGERPRINT"
    | "MISSING_FINGERPRINT" | "OFF_WORKED" | "OFF"
    | "HOLIDAY_WORKED" | "HOLIDAY" | "UNSCHEDULED_WITH_FINGERPRINT" | "UNASSIGNED";
  export function classifyFingerprintDay(
    scheduleStatus: string|null|undefined,
    scanCount: number|string|null|undefined,
    reviewStatus?: string|null
  ): { status: FingerprintDayStatus; hasFingerprint: boolean; canReviewAsOff: boolean };
}
