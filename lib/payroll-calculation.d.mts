export type DistanceTier = { min_km?: number; max_km: number | null; daily_amount: number };
export function uniqueDates(values: string[]): string[];
export function calculateDailyPay(rate: number|null|undefined, eligibleDates: string[], unpaidDates?: string[]): {amount:number|null;payableDays:number;status:"KNOWN"|"PENDING";reason:string};
export function calculateMonthlyProrata(amount:number|null|undefined,basisDays:number,eligibleDays:number): {amount:number|null;status:"KNOWN"|"PENDING";reason:string};
export function calculateDailyDistanceTransport(distanceKm:number|null|undefined,eligibleDays:number,tiers:DistanceTier[]): {amount:number|null;eligible_days:number;status:"KNOWN"|"PENDING";reason:string};
export function calculateApprovedOvertime(minutes:number,payType:"DAILY"|"MONTHLY",dailyRate:number|null|undefined,monthlySalary:number|null|undefined,policy:any): {amount:number|null;status:"KNOWN"|"PENDING"|"NOT_APPLICABLE";reason:string};
export function calculateDailyTransport(dailyRate:number|null|undefined,verifiedAttendanceDays:number): {amount:number|null;eligible_days:number;status:"KNOWN"|"PENDING";reason:string};
export type PayrollAttendanceRow = { attendance_date: string; status: string; verification_status: string; check_in?: string|null; check_out?: string|null; effective_work_minutes?: number|null };
export function resolvePayrollAttendanceDays(attendanceRows: PayrollAttendanceRow[], scheduledDates: string[]): { presentDays: number; payableDates: string[]; mismatchedPresentDates: string[]; incompletePresentDates: string[]; verifiedDates: string[] };
export function resolvePtAppDailyTransportRate(distanceKm:number|null|undefined): {rate:number|null;status:"KNOWN"|"PENDING";tier?:string;reason?:string};
export type BpjsFixedAssignment = { component_code?: string; code?: string; active?: boolean; effective_from?: string; calculation_method?: string; amount: number|string };
export function calculateBpjsFixedAssignment(assignments:BpjsFixedAssignment[]): {amount:number|null;status:"KNOWN"|"PENDING";reason:string};

export function resolvePtAppTransportEligibility(placement:string|null|undefined,payType:string|null|undefined,isHeadOfProduction?:boolean,distanceKm?:number|null): {status:"DAILY"|"MONTHLY"|"NOT_APPLICABLE"|"PENDING";reason:string};
