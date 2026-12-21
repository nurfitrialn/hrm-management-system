export type DistanceTier = { min_km?: number; max_km: number | null; daily_amount: number };
export function uniqueDates(values: string[]): string[];
export function calculateDailyPay(rate: number|null|undefined, eligibleDates: string[], unpaidDates?: string[]): {amount:number|null;payableDays:number;status:"KNOWN"|"PENDING";reason:string};
export function calculateMonthlyProrata(amount:number|null|undefined,basisDays:number,eligibleDays:number): {amount:number|null;status:"KNOWN"|"PENDING";reason:string};
export function calculateDailyDistanceTransport(distanceKm:number|null|undefined,eligibleDays:number,tiers:DistanceTier[]): {amount:number|null;eligible_days:number;status:"KNOWN"|"PENDING";reason:string};
export function calculateApprovedOvertime(minutes:number,payType:"DAILY"|"MONTHLY",dailyRate:number|null|undefined,monthlySalary:number|null|undefined,policy:any): {amount:number|null;status:"KNOWN"|"PENDING"|"NOT_APPLICABLE";reason:string};
export function calculateDailyTransport(dailyRate:number|null|undefined,verifiedAttendanceDays:number): {amount:number|null;eligible_days:number;status:"KNOWN"|"PENDING";reason:string};
export function resolvePtAppDailyTransportRate(distanceKm:number|null|undefined): {rate:number|null;status:"KNOWN"|"PENDING";tier?:string;reason?:string};
export function calculateBpjsFixedAssignment(assignments:any[]): {amount:number|null;status:"KNOWN"|"PENDING";reason:string};
