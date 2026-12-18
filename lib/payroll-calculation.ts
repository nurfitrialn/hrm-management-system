export type DistanceTier = { min_km?: number; max_km: number | null; daily_amount: number };
export type TransportPolicy = { monthly_enabled?: boolean; monthly_prorata_days?: number; daily_distance_enabled?: boolean; distance_tiers?: DistanceTier[]; exclude_work_accident?: boolean; pkwtt_leave_reduces_transport?: boolean };
export type TransportCalculation = { status: "KNOWN" | "PENDING" | "NOT_APPLICABLE"; amount: number | null; eligible_days: number; reason: string };

export function uniqueDates(values: string[]): string[] { return [...new Set(values.filter(Boolean))]; }
export function calculateDailyPay(rate: number | null | undefined, eligibleDates: string[], unpaidDates: string[] = []) {
  const eligible = new Set(uniqueDates(eligibleDates));
  const unpaid = new Set(uniqueDates(unpaidDates));
  const payableDays = [...eligible].filter(date => !unpaid.has(date)).length;
  if (rate == null || !Number.isFinite(rate) || rate <= 0) return { amount: null, payableDays, status: "PENDING" as const, reason: "Tarif harian belum tersedia atau tidak valid." };
  return { amount: rate * payableDays, payableDays, status: "KNOWN" as const, reason: "Tarif harian × tanggal eligible unik setelah pengurangan tanggal tidak dibayar." };
}
export function calculateMonthlyProrata(monthlyAmount: number | null | undefined, basisDays: number, eligibleDays: number) {
  if (monthlyAmount == null || !Number.isFinite(monthlyAmount) || monthlyAmount < 0 || ![20,22,25].includes(basisDays) || !Number.isFinite(eligibleDays) || eligibleDays < 0) return { amount: null, status: "PENDING" as const, reason: "Nominal/basis prorata/hari eligible belum valid." };
  return { amount: monthlyAmount / basisDays * eligibleDays, status: "KNOWN" as const, reason: "Nominal bulanan ÷ basis prorata × hari eligible." };
}
export function calculateDailyDistanceTransport(distanceKm: number | null | undefined, eligibleDays: number, tiers: DistanceTier[]): TransportCalculation {
  if (distanceKm == null || !Number.isFinite(distanceKm) || distanceKm < 0) return { amount: null, eligible_days: 0, status: "PENDING", reason: "Jarak satu arah karyawan belum diisi." };
  if (!Number.isFinite(eligibleDays) || eligibleDays < 0) return { amount: null, eligible_days: 0, status: "PENDING", reason: "Jumlah hari eligible tidak valid." };
  const tier = tiers.find(item => distanceKm >= (item.min_km ?? 0) && (item.max_km === null || distanceKm <= item.max_km));
  if (!tier || !Number.isFinite(tier.daily_amount) || tier.daily_amount < 0) return { amount: null, eligible_days: eligibleDays, status: "PENDING", reason: "Jarak tidak cocok dengan tier kebijakan transport." };
  return { amount: tier.daily_amount * eligibleDays, eligible_days: eligibleDays, status: "KNOWN", reason: eligibleDays + " hari eligible × Rp " + tier.daily_amount.toLocaleString("id-ID") + " untuk jarak " + distanceKm + " km." };
}
export function calculateApprovedOvertime(minutes: number, payType: "DAILY"|"MONTHLY", dailyRate: number|null|undefined, monthlySalary: number|null|undefined, policy: any) {
  if (!Number.isFinite(minutes) || minutes < 0) return { amount: null, status: "PENDING" as const, reason: "Menit lembur tidak valid." };
  if (minutes === 0) return { amount: 0, status: "NOT_APPLICABLE" as const, reason: "Tidak ada lembur disetujui." };
  if (policy?.status !== "APPROVED" || policy?.method !== "HOURLY" || policy?.company_policy_confirmed !== true) return { amount: null, status: "PENDING" as const, reason: "Kebijakan lembur belum disetujui dan dikonfirmasi." };
  const settings = payType === "DAILY" ? policy.daily : policy.monthly;
  const divisor = Number(settings?.divisor || policy.divisor || 0);
  const factor = Number(settings?.factor || 0);
  const dailyBase = settings?.base;
  const baseWage = payType === "DAILY" ? (dailyBase === "BASIC_X_25" ? Number(dailyRate||0)*25 : dailyBase === "BASIC_X_26" ? Number(dailyRate||0)*26 : 0) : Number(monthlySalary||0);
  if (!(divisor > 0) || !(factor > 0) || !(baseWage > 0)) return { amount: null, status: "PENDING" as const, reason: "Divisor, faktor, atau dasar tarif belum ditetapkan pada kebijakan APPROVED." };
  return { amount: minutes / 60 * (baseWage / divisor) * factor, status: "KNOWN" as const, reason: "approved_minutes ÷ 60 × (dasar upah ÷ divisor) × faktor kebijakan." };
}
