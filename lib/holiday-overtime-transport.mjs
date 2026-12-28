/** @param {Array<any>} rows @param {string} employeeId @param {Array<any>} schedules @param {string} placement @param {string} position @param {string} payType @param {number|null} distanceKm @param {number|null} monthlyTransport @param {number|null} monthlyBasis */
export function calculateHolidayOvertimeTransport(rows = [], employeeId, schedules = [], placement = "", position = "", payType = "", distanceKm = null, monthlyTransport = null, monthlyBasis = null) {
  const normalizedPlacement = String(placement || "").trim().toUpperCase();
  const normalizedPosition = String(position || "").trim().toUpperCase();
  const isPlant1Head = normalizedPlacement.includes("PLANT 1") && normalizedPosition.includes("KEPALA PRODUKSI") && String(payType).toUpperCase() === "MONTHLY";
  const isPlant2 = normalizedPlacement.includes("PLANT 2");
  if (!isPlant2 && !isPlant1Head) return { amount: 0, eligible_days: 0, dates: [], status: "NOT_APPLICABLE", detail: "Penempatan tidak memenuhi kebijakan transport lembur hari libur." };
  const scheduleById = new Map(schedules.map(row => [row.id, row]));
  const dates = [...new Set(rows.filter(row => row.employee_id === employeeId && row.status === "APPROVED" && row.source_type === "HOLIDAY_FINGERPRINT" && row.source_work_schedule_id && scheduleById.has(row.source_work_schedule_id) && ["DAY_OFF", "HOLIDAY"].includes(scheduleById.get(row.source_work_schedule_id).schedule_status)).map(row => String(row.work_date)))].sort();
  if (!dates.length) return { amount: 0, eligible_days: 0, dates: [], status: "KNOWN", detail: "Tidak ada lembur hari libur APPROVED." };
  if (isPlant1Head || String(payType).toUpperCase() === "MONTHLY") {
    if (![20,22,25].includes(Number(monthlyBasis)) || !Number.isFinite(Number(monthlyTransport)) || Number(monthlyTransport) < 0) return { amount: null, eligible_days: dates.length, dates, status: "PENDING", detail: "Nominal transport atau basis prorata Manajemen belum valid." };
    const amount = Number(monthlyTransport) / Number(monthlyBasis) * dates.length;
    return { amount, eligible_days: dates.length, dates, status: "KNOWN", detail: "Transport bulanan ÷ " + monthlyBasis + " × " + dates.length + " hari." };
  }
  const distance = Number(distanceKm);
  if (!Number.isFinite(distance) || distance < 0) return { amount: null, eligible_days: dates.length, dates, status: "PENDING", detail: "Jarak karyawan belum tersedia atau tidak valid." };
  const rate = distance < 10 ? 10000 : distance <= 20 ? 15000 : 20000;
  return { amount: rate * dates.length, eligible_days: dates.length, dates, status: "KNOWN", detail: dates.length + " hari × Rp " + rate + " berdasarkan jarak " + distance + " km." };
}
