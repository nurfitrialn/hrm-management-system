export const WAREHOUSE_RESET_SCOPE = {
  department: "WAREHOUSE",
  from: "2026-11-01",
  to: "2026-12-31",
} as const;

export function isWarehouseResetDate(value: string): boolean {
  return value >= WAREHOUSE_RESET_SCOPE.from && value <= WAREHOUSE_RESET_SCOPE.to;
}
export function isWholeWarehouseResetImport(rows: Array<{npk:string;date:string;department:string|null}>): boolean {
  return rows.length>0 && rows.every(row =>
    row.department?.trim().toUpperCase()==="WAREHOUSE" && isWarehouseResetDate(row.date)
  );
}
export function isWholeWarehouseScheduleBatch(rows: Array<{department:string|null;date:string}>): boolean {
  return rows.length>0 && rows.every(row =>
    row.department?.trim().toUpperCase()==="WAREHOUSE" && isWarehouseResetDate(row.date)
  );
}
