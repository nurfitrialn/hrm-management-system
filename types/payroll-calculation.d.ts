// Type declarations for the payroll helper module.
declare module "@/lib/payroll-calculation.mjs" {
  export function calculateDailyTransport(rate: number|null, verifiedAttendanceDays: number): { amount: number|null; eligible_days: number; status: string; reason: string };
  export function calculateMonthlyProrata(amount: number|null, basisDays: number, eligibleDays: number): { amount: number|null; status: string; reason: string };
  export function resolvePtAppDailyTransportRate(distanceKm: number|null): { rate: number|null; status: string; tier?: string; reason?: string };
  export function calculateBpjsFixedAssignment(assignments: Array<{ component_code?: string; code?: string; amount: number|string; calculation_method?: string; effective_from?: string; active?: boolean }>): { amount: number|null; status: string; reason: string };
  export function resolveBpjsEmploymentEmployeeRates(assignedTotalRate: number, employmentSettings: Record<string, any>): { status: string; settings: Record<string, any>|null; reason: string };
  export function calculateBpjsEmploymentEmployeeDeduction(wageBase: number, employmentSettings: { jht?: { enabled?: boolean; employee_rate?: number }; jp?: { enabled?: boolean; employee_rate?: number; monthly_wage_cap?: number } }, assignedCombinedRate?: number|null): { amount: number|null; jht_amount?: number; jp_amount?: number; status: string; reason: string };
  export function resolveBpjsWageBaseSetting(settings: Record<string, any>|null|undefined): "BASIC_ONLY"|"BASIC_PLUS_FIXED"|null;
  export function resolveBpjsPayrollDisplayResult(calculation: { healthStatus: string; healthAmount: number; healthReason?: string; employmentStatus: string; employmentAmount: number; employmentReason?: string }|null, componentType: "HEALTH"|"EMPLOYMENT"): { amount: number|null; status: string; reason: string };
  export function getJakartaDate(now?: Date): string;
  export function resolvePayrollPreviewCutoff(periodStart: string, periodEnd: string, asOfDate: string): string|null;
  export type PayrollAttendanceRow = { attendance_date: string; status: string; verification_status: string; check_in?: string|null; check_out?: string|null; effective_work_minutes?: number|null };
  export function resolvePayrollAttendanceDays(attendanceRows: PayrollAttendanceRow[], scheduledDates: string[]): { presentDays: number; payableDates: string[]; mismatchedPresentDates: string[]; incompletePresentDates: string[]; verifiedDates: string[] };
  export type ApprovedOvertimeRow = { id?: string|number|null; status?: "APPROVED"|"PAID"|string|null; approved_minutes?: number|string|null };
  export function resolveApprovedOvertimeMinutes(rows?: ApprovedOvertimeRow[]): number;
}
