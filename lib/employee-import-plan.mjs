export function normalizeEmployeeNpk(value) {
  return String(value ?? "").trim().toUpperCase();
}

export function getEmployeeImportAction(row, mode, updateFields) {
  if (row?.issue) return "ERROR";
  if (row?.existingId) {
    if (mode === "INSERT_ONLY") return "SKIP";
    const current = row.existingEmployee;
    if (!current) return "ERROR";
    const values = {
      full_name: String(row.full_name ?? "").trim(),
      department_id: row.department_id ?? "",
      position_id: row.position_id ?? "",
      placement: row.placement ?? "",
      transport_distance_km: String(row.transport_distance_km ?? "").trim() === "" ? (current.transport_distance_km == null ? null : Number(current.transport_distance_km)) : Number(row.transport_distance_km),
      employment_type: row.employment_type ?? "",
      employment_status: row.employment_status ?? "",
      join_date: row.join_date ?? ""
    };
    const original = {
      full_name: current.full_name ?? "",
      department_id: current.department_id ?? "",
      position_id: current.position_id ?? "",
      placement: current.placement ?? "",
      transport_distance_km: current.transport_distance_km == null ? null : Number(current.transport_distance_km),
      employment_type: current.employment_type ?? "",
      employment_status: current.employment_status ?? "",
      join_date: current.join_date ?? ""
    };
    return (updateFields ?? []).some((field) => values[field] !== original[field])
      ? "UPDATE"
      : "UNCHANGED";
  }
  return mode === "UPDATE_ONLY" ? "SKIP" : "INSERT";
}
