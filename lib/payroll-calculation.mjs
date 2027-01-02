/** Pure payroll calculation helpers shared by preview logic and node tests. */
export function uniqueDates(values) { return [...new Set((values || []).filter(Boolean))]; }
export function calculateDailyPay(rate, eligibleDates, unpaidDates = []) {
  const eligible = new Set(uniqueDates(eligibleDates));
  const unpaid = new Set(uniqueDates(unpaidDates));
  const payableDays = [...eligible].filter(date => !unpaid.has(date)).length;
  if (rate == null || !Number.isFinite(rate) || rate <= 0) return { amount: null, payableDays, status: "PENDING", reason: "Tarif harian belum tersedia atau tidak valid." };
  return { amount: rate * payableDays, payableDays, status: "KNOWN", reason: "Tarif harian × tanggal eligible unik setelah pengurangan tanggal tidak dibayar." };
}
export function calculateMonthlyProrata(monthlyAmount, basisDays, eligibleDays) {
  if (monthlyAmount == null || !Number.isFinite(monthlyAmount) || monthlyAmount < 0 || ![20,22,25].includes(basisDays) || !Number.isFinite(eligibleDays) || eligibleDays < 0) return { amount: null, status: "PENDING", reason: "Nominal/basis prorata/hari eligible belum valid." };
  return { amount: monthlyAmount / basisDays * eligibleDays, status: "KNOWN", reason: "Nominal bulanan ÷ basis prorata × hari eligible." };
}
export function calculateDailyTransport(dailyRate, verifiedAttendanceDays) {
  if (dailyRate == null || !Number.isFinite(dailyRate) || dailyRate < 0) return { amount: null, eligible_days: 0, status: "PENDING", reason: "Tarif transport harian belum valid." };
  if (!Number.isFinite(verifiedAttendanceDays) || verifiedAttendanceDays < 0) return { amount: null, eligible_days: 0, status: "PENDING", reason: "Jumlah hari masuk terverifikasi tidak valid." };
  return { amount: dailyRate * verifiedAttendanceDays, daily_rate: dailyRate, eligible_days: verifiedAttendanceDays, status: "KNOWN", reason: dailyRate + " per hari × " + verifiedAttendanceDays + " hari masuk terverifikasi; tanpa prorata bulanan." };
}
export function calculateDailyDistanceTransport(distanceKm, eligibleDays, tiers) {
  if (distanceKm == null || !Number.isFinite(distanceKm) || distanceKm < 0) return { amount: null, eligible_days: 0, status: "PENDING", reason: "Jarak satu arah karyawan belum diisi." };
  if (!Number.isFinite(eligibleDays) || eligibleDays < 0) return { amount: null, eligible_days: 0, status: "PENDING", reason: "Jumlah hari eligible tidak valid." };
  const tier = (tiers || []).find(item => distanceKm >= (item.min_km ?? 0) && (item.max_km == null || distanceKm <= item.max_km));
  if (!tier || !Number.isFinite(tier.daily_amount) || tier.daily_amount < 0) return { amount: null, eligible_days: eligibleDays, status: "PENDING", reason: "Jarak tidak cocok dengan tier kebijakan transport." };
  return { amount: tier.daily_amount * eligibleDays, eligible_days: eligibleDays, status: "KNOWN", reason: eligibleDays + " hari eligible × Rp " + tier.daily_amount.toLocaleString("id-ID") + " untuk jarak " + distanceKm + " km." };
}

// Resolve PT APP transport eligibility from placement + payroll role category.
// Plant 1 daily-paid staff are excluded regardless of recorded distance. The
// Plant 1 Head of Production exception is eligible only for monthly transport.
export function resolvePtAppTransportEligibility(placement, payType, isHeadOfProduction = false, distanceKm = null) {
  const location = String(placement || "").trim().toUpperCase().replace(/\\s+/g, " ");
  const normalizedPayType = String(payType || "").trim().toUpperCase();
  const isPlant1 = location.includes("PLANT 1");
  if (isPlant1 && isHeadOfProduction) {
    if (normalizedPayType !== "MONTHLY") return { status: "NOT_APPLICABLE", reason: "Kepala Produksi Plant 1 tidak menggunakan transport harian; gunakan kompensasi Manajemen bulanan." };
    if (distanceKm !== null && distanceKm !== undefined && (!Number.isFinite(Number(distanceKm)) || Number(distanceKm) < 0)) return { status: "PENDING", reason: "Nilai jarak tidak valid; periksa data jarak karyawan." };
    return { status: "MONTHLY", reason: "Kepala Produksi Plant 1 menggunakan tunjangan transport bulanan kategori Manajemen." };
  }
  if (isPlant1) return { status: "NOT_APPLICABLE", reason: "Tunjangan transport tidak berlaku untuk karyawan Plant 1 selain Kepala Produksi." };
  return { status: normalizedPayType === "MONTHLY" ? "MONTHLY" : normalizedPayType === "DAILY" ? "DAILY" : "PENDING", reason: "Mengikuti kebijakan transport lokasi dan kategori penggajian." };
}

// PT APP daily transport bands are applied directly from the employee's stored one-way distance.
// These are payroll rules supplied by the company, not an effective-dated payroll-policy dependency.
export function resolvePtAppDailyTransportRate(distanceKm) {
  if (distanceKm == null || !Number.isFinite(distanceKm) || distanceKm < 0) {
    return { rate: null, status: "PENDING", reason: "Jarak rumah karyawan belum tersedia atau tidak valid." };
  }
  if (distanceKm < 10) return { rate: 10000, status: "KNOWN", tier: "DI_BAWAH_10_KM" };
  if (distanceKm <= 20) return { rate: 15000, status: "KNOWN", tier: "10_SAMPAI_20_KM" };
  return { rate: 20000, status: "KNOWN", tier: "DI_ATAS_20_KM" };
}


// Calculate only the employee-paid BPJS Ketenagakerjaan portions for employees
// who already have an active BPJS_KETENAGAKERJAAN assignment. JKK and JKM
// are employer-paid and must never reduce take-home pay.
export function resolveBpjsEmploymentEmployeeRates(assignedTotalRate, employmentSettings) {
  const total = Number(assignedTotalRate);
  if (!Number.isFinite(total) || total <= 0 || !employmentSettings || typeof employmentSettings !== "object") {
    return { status: "PENDING", settings: null, reason: "Persentase penetapan BPJS Ketenagakerjaan atau kebijakan belum valid." };
  }
  const jht = employmentSettings.jht || {};
  const jp = employmentSettings.jp || {};
  const jhtRate = jht.enabled === false ? 0 : Number(jht.employee_rate);
  const jpRate = jp.enabled === false ? 0 : Number(jp.employee_rate);
  if (Number.isFinite(jhtRate) && Number.isFinite(jpRate)) {
    if (Math.abs((jhtRate + jpRate) - total) > 0.000001) {
      return { status: "PENDING", settings: null, reason: "Total tarif JHT dan JP pada kebijakan (" + (jhtRate + jpRate) + "%) tidak sama dengan penetapan karyawan (" + total + "%)." };
    }
    return { status: "KNOWN", settings: employmentSettings, reason: "Tarif JHT dan JP sesuai kebijakan." };
  }
  // PT APP confirmed 3% employee deduction as JHT 2% + JP 1%.
  if (Math.abs(total - 3) <= 0.000001 && jht.enabled !== false && jp.enabled !== false) {
    return {
      status: "KNOWN",
      settings: {
        ...employmentSettings,
        jht: { ...jht, employee_rate: 2 },
        jp: { ...jp, employee_rate: 1 }
      },
      reason: "Tarif penetapan 3% diuraikan menjadi JHT 2% + JP 1%."
    };
  }
  return { status: "PENDING", settings: null, reason: "Tarif JHT/JP belum lengkap pada kebijakan BPJS APPROVED." };
}

export function calculateBpjsEmploymentEmployeeDeduction(wageBase, employmentSettings, assignedCombinedRate = null) {
  if (!Number.isFinite(wageBase) || wageBase < 0 || !employmentSettings || typeof employmentSettings !== "object") {
    return { amount: null, status: "PENDING", reason: "Dasar upah atau pengaturan BPJS Ketenagakerjaan belum valid." };
  }
  if (assignedCombinedRate !== null && assignedCombinedRate !== undefined) {
    const rate = Number(assignedCombinedRate);
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
      return { amount: null, status: "PENDING", reason: "Persentase gabungan BPJS Ketenagakerjaan pada penetapan karyawan tidak valid." };
    }
    return {
      amount: wageBase * rate / 100,
      employee_rate: rate,
      status: "KNOWN",
      reason: "Potongan BPJS Ketenagakerjaan memakai persentase gabungan penetapan karyawan (" + rate + "% = JHT + JP). JKK/JKM tidak mengurangi THP."
    };
  }
  const jht = employmentSettings.jht || {};
  const jp = employmentSettings.jp || {};
  const jhtRate = jht.enabled === false ? 0 : Number(jht.employee_rate);
  const jpRate = jp.enabled === false ? 0 : Number(jp.employee_rate);
  if (![jhtRate, jpRate].every(rate => Number.isFinite(rate) && rate >= 0 && rate <= 100)) {
    return { amount: null, status: "PENDING", reason: "Tarif bagian karyawan JHT/JP belum lengkap atau tidak valid pada kebijakan BPJS APPROVED." };
  }
  const jpCap = Number(jp.monthly_wage_cap || 0);
  if (jp.enabled !== false && (!(jpCap > 0) || !Number.isFinite(jpCap))) {
    return { amount: null, status: "PENDING", reason: "Batas upah JP belum valid pada kebijakan BPJS APPROVED." };
  }
  const jhtAmount = wageBase * jhtRate / 100;
  const jpAmount = (jp.enabled === false ? 0 : Math.min(wageBase, jpCap)) * jpRate / 100;
  return {
    amount: jhtAmount + jpAmount,
    jht_amount: jhtAmount,
    jp_amount: jpAmount,
    status: "KNOWN",
    reason: "Potongan karyawan BPJS Ketenagakerjaan = JHT " + jhtRate + "% + JP " + jpRate + "% (JP mengikuti batas upah). JKK/JKM tidak mengurangi THP."
  };
}

// BPJS assignments are employee-specific. Fixed assignments are stored rupiah amounts;
// percentage assignments require an approved policy wage base and are calculated elsewhere.
// Read the BPJS result produced by the payroll calculation engine. The BPJS
// settings screen and Payroll Preview must display this same result, never
// recalculate the percentage independently from transient UI data.
// Older APPROVED BPJS policy snapshots may predate the explicit employment wage_base field.
 // The BPJS settings form has always defaulted this field to BASIC_PLUS_FIXED when absent.
 // Apply that same documented UI default only when the employment settings object exists.
export function resolveBpjsWageBaseSetting(settings) {
  if (!settings || typeof settings !== "object") return null;
  const value = String(settings.wage_base || "BASIC_PLUS_FIXED").toUpperCase();
  return value === "BASIC_ONLY" || value === "BASIC_PLUS_FIXED" ? value : null;
}

export function resolveBpjsPayrollDisplayResult(calculation, componentType) {
  if (!calculation) return { amount: null, status: "PENDING", reason: "Kalkulasi periode belum tersedia; hitung ulang dari sumber payroll." };
  const type = String(componentType || "").toUpperCase();
  const status = type === "HEALTH" ? calculation.healthStatus : type === "EMPLOYMENT" ? calculation.employmentStatus : "PENDING";
  const amount = type === "HEALTH" ? calculation.healthAmount : type === "EMPLOYMENT" ? calculation.employmentAmount : null;
  const reason = type === "HEALTH" ? calculation.healthReason : type === "EMPLOYMENT" ? calculation.employmentReason : "Jenis BPJS tidak dikenali.";
  if (status !== "KNOWN") return { amount: null, status: "PENDING", reason: reason || "Komponen BPJS belum valid." };
  const numericAmount = Number(amount);
  if (!Number.isFinite(numericAmount) || numericAmount < 0) return { amount: null, status: "PENDING", reason: "Nominal hasil kalkulasi BPJS tidak valid." };
  return { amount: numericAmount, status: "KNOWN", reason: reason || "Nominal berasal dari kalkulasi payroll periode terpilih." };
}

export function calculateBpjsFixedAssignment(assignments) {
  const rows = (assignments || []).filter(item => item && item.active !== false);
  const seen = new Set();
  let total = 0;
  for (const item of rows) {
    const key = String(item.component_code || item.code || "") + "|" + String(item.effective_from || "");
    if (!item.component_code && !item.code) return { amount: null, status: "PENDING", reason: "Kode komponen BPJS tidak tersedia." };
    if (seen.has(key)) return { amount: null, status: "PENDING", reason: "Terdapat penetapan BPJS ganda pada periode yang sama." };
    seen.add(key);
    if (String(item.calculation_method || "FIXED").toUpperCase() !== "FIXED") {
      return { amount: null, status: "PENDING", reason: "Komponen BPJS persentase membutuhkan dasar upah dan kebijakan BPJS APPROVED." };
    }
    const amount = Number(item.amount);
    if (!Number.isFinite(amount) || amount < 0) return { amount: null, status: "PENDING", reason: "Nominal BPJS tetap tidak valid." };
    total += amount;
  }
  return { amount: total, status: "KNOWN", reason: "Jumlah nominal potongan karyawan dari penetapan BPJS aktif; tanpa iuran perusahaan." };
}

export function calculateApprovedOvertime(minutes, payType, dailyRate, monthlySalary, policy) {
  if (!Number.isFinite(minutes) || minutes < 0) return { amount: null, status: "PENDING", reason: "Menit lembur tidak valid." };
  if (minutes === 0) return { amount: 0, status: "NOT_APPLICABLE", reason: "Tidak ada lembur disetujui." };
  if (policy?.status !== "APPROVED" || policy?.method !== "HOURLY" || policy?.company_policy_confirmed !== true) return { amount: null, status: "PENDING", reason: "Kebijakan lembur belum disetujui dan dikonfirmasi." };
  const settings = payType === "DAILY" ? policy.daily : policy.monthly;
  const divisor = Number(settings?.divisor || policy.divisor || 0);
  const factor = Number(settings?.factor || 0);
  const base = settings?.base;
  const baseWage = payType === "DAILY" ? (base === "BASIC_X_25" ? Number(dailyRate || 0)*25 : base === "BASIC_X_26" ? Number(dailyRate || 0)*26 : 0) : Number(monthlySalary || 0);
  if (!(divisor > 0) || !(factor > 0) || !(baseWage > 0)) return { amount: null, status: "PENDING", reason: "Divisor, faktor, atau dasar tarif belum ditetapkan pada kebijakan APPROVED." };
  return { amount: minutes / 60 * (baseWage / divisor) * factor, status: "KNOWN", reason: "approved_minutes ÷ 60 × (dasar upah ÷ divisor) × faktor kebijakan." };
}


// Use a date-only value in the Asia/Jakarta calendar; do not depend on the browser's local timezone.
export function getJakartaDate(now = new Date()) {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) throw new Error("Waktu acuan payroll tidak valid.");
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(now);
  const values = Object.fromEntries(parts.filter(part => part.type !== "literal").map(part => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

// Preview is calculated only inside the selected payroll period and never beyond today in Jakarta.
export function resolvePayrollPreviewCutoff(periodStart, periodEnd, asOfDate) {
  const isIsoDate = value => {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(value + "T00:00:00.000Z");
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  };
  if (!isIsoDate(periodStart) || !isIsoDate(periodEnd) || !isIsoDate(asOfDate) || periodStart > periodEnd) {
    throw new Error("Rentang tanggal payroll preview tidak valid.");
  }
  // A future period has not started; return null so callers can show an empty simulation safely.
  if (asOfDate < periodStart) return null;
  return asOfDate < periodEnd ? asOfDate : periodEnd;
}


// Reconcile verified payroll attendance against unique scheduled dates.
// Normal payable presence requires both scans and a positive effective duration.
// Duplicate records on a date count once; invalid/mismatched rows remain auditable.
export function resolvePayrollAttendanceDays(attendanceRows = [], scheduledDates = []) {
  const scheduled = new Set(uniqueDates(scheduledDates));
  const verifiedByDate = new Map();
  for (const row of attendanceRows || []) {
    if (!["VERIFIED", "LOCKED"].includes(String(row?.verification_status || "").toUpperCase())) continue;
    const date = String(row?.attendance_date || "");
    if (!date) continue;
    const prior = verifiedByDate.get(date);
    const isPresent = ["PRESENT", "LATE"].includes(String(row?.status || "").toUpperCase());
    const priorPresent = prior && ["PRESENT", "LATE"].includes(String(prior.status || "").toUpperCase());
    if (!prior || (isPresent && !priorPresent)) verifiedByDate.set(date, row);
  }
  const isCompletePresent = row =>
    ["PRESENT", "LATE"].includes(String(row?.status || "").toUpperCase()) &&
    Boolean(row?.check_in) && Boolean(row?.check_out) &&
    Number.isFinite(Number(row?.effective_work_minutes)) &&
    Number(row.effective_work_minutes) > 0 &&
    new Date(row.check_out).getTime() > new Date(row.check_in).getTime();
  const payableDates = [...verifiedByDate.entries()]
    .filter(([date, row]) => scheduled.has(date) && isCompletePresent(row))
    .map(([date]) => date)
    .sort();
  const mismatchedPresentDates = [...verifiedByDate.entries()]
    .filter(([date, row]) => !scheduled.has(date) && isCompletePresent(row))
    .map(([date]) => date)
    .sort();
  const incompletePresentDates = [...verifiedByDate.entries()]
    .filter(([, row]) => ["PRESENT", "LATE"].includes(String(row?.status || "").toUpperCase()) && !isCompletePresent(row))
    .map(([date]) => date)
    .sort();
  return {
    presentDays: payableDates.length,
    payableDates,
    mismatchedPresentDates,
    incompletePresentDates,
    verifiedDates: [...verifiedByDate.keys()].sort()
  };
}


// Include approved and previously paid rows in preview/history visibility.
// PAID rows are displayed for reconciliation and must not be paid again.
// Deduplicate by database ID so repeated source rows cannot inflate minutes.
export function resolveApprovedOvertimeMinutes(rows = []) {
  const seen = new Set();
  let total = 0;
  for (const row of rows || []) {
    if (!["APPROVED", "PAID"].includes(String(row?.status || "").toUpperCase())) continue;
    const id = row?.id == null ? null : String(row.id);
    if (id && seen.has(id)) continue;
    if (id) seen.add(id);
    const minutes = Number(row?.approved_minutes);
    if (!Number.isFinite(minutes) || minutes < 0) continue;
    total += minutes;
  }
  return total;
}
