/** @param {Array<any>} rows @param {string} employeeId @param {Array<any>} schedules @param {string} placement @param {string} position @param {string} payType @param {number|null} distanceKm @param {number|null} monthlyTransport @param {number|null} monthlyBasis @param {string|null} npk */
export function calculateHolidayOvertimeTransport(rows = [], employeeId, schedules = [], placement = "", position = "", payType = "", distanceKm = null, monthlyTransport = null, monthlyBasis = null, npk = null) {
  const normalizedPlacement = String(placement || "").trim().toUpperCase();
  const normalizedPosition = String(position || "").trim().toUpperCase();
  const normalizedPayType = String(payType || "").trim().toUpperCase();
  const normalizedNpk = String(npk || "").trim().toUpperCase();
  const isMonthly = normalizedPayType === "MONTHLY";
  const isPlant1Head = normalizedPlacement.includes("PLANT 1") && normalizedPosition.includes("KEPALA PRODUKSI") && isMonthly;
  const isPlant2 = normalizedPlacement.includes("PLANT 2");
  if (!isPlant2 && !isPlant1Head) return { amount: 0, eligible_days: 0, dates: [], status: "NOT_APPLICABLE", detail: "Penempatan tidak memenuhi kebijakan transport lembur hari libur." };
  const scheduleById = new Map(schedules.map(row => [row.id, row]));
  const eligibleStatuses = new Set(["APPROVED", "PAID"]);
  const dates = [...new Set(rows.filter(row => {
    if (String(row.employee_id) !== String(employeeId)) return false;
    if (!eligibleStatuses.has(String(row.status || "").toUpperCase())) return false;
    if (row.source_type !== "HOLIDAY_FINGERPRINT" || !row.source_work_schedule_id) return false;
    const schedule = scheduleById.get(row.source_work_schedule_id);
    if (!schedule) return false;
    if (String(schedule.employee_id) !== String(row.employee_id)) return false;
    if (String(schedule.work_date) !== String(row.work_date)) return false;
    return ["DAY_OFF", "HOLIDAY"].includes(String(schedule.schedule_status || "").toUpperCase());
  }).map(row => String(row.work_date)).filter(Boolean))].sort();
  if (!dates.length) return { amount: 0, eligible_days: 0, dates: [], status: "KNOWN", detail: "Tidak ada lembur hari libur APPROVED/PAID yang eligible." };
  if (isMonthly) {
    const amount = Number(monthlyTransport);
    if (!Number.isFinite(amount) || amount < 0) return { amount: null, eligible_days: dates.length, dates, status: "PENDING", detail: "Nominal transport bulanan belum valid." };
    if (amount === 0) return { amount: 0, eligible_days: dates.length, dates, status: "KNOWN", detail: "Nominal transport bulanan Rp0; tidak ada tambahan transport lembur." };
    const configuredBasis = Number(monthlyBasis);
    const divisor = ["M072512", "P022131"].includes(normalizedNpk) ? 25 : (Number.isFinite(configuredBasis) && configuredBasis > 0 ? configuredBasis : 22);
    const dailyExtra = amount / divisor;
    const extra = dailyExtra * dates.length;
    return { amount: extra, eligible_days: dates.length, dates, status: "KNOWN", detail: "Transport bulanan aktual Rp " + amount.toLocaleString("id-ID") + " ÷ " + divisor + " × " + dates.length + " tanggal lembur eligible (NPK " + (normalizedNpk || "tidak tersedia") + ")." };
  }
  const distance = Number(distanceKm);
  if (!Number.isFinite(distance) || distance < 0) return { amount: null, eligible_days: dates.length, dates, status: "PENDING", detail: "Jarak karyawan belum tersedia atau tidak valid." };
  const rate = distance < 10 ? 10000 : distance <= 20 ? 15000 : 20000;
  return { amount: rate * dates.length, eligible_days: dates.length, dates, status: "KNOWN", detail: dates.length + " hari × Rp " + rate + " berdasarkan jarak " + distance + " km." };
}
