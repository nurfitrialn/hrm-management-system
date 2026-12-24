export type EmployeeImportMode = "INSERT_ONLY" | "UPDATE_ONLY" | "UPSERT";
export type EmployeeImportField = "full_name" | "department_id" | "position_id" | "placement" | "transport_distance_km" | "employment_type" | "employment_status" | "join_date";
export type EmployeeImportAction = "UPDATE" | "INSERT" | "UNCHANGED" | "SKIP" | "ERROR";
export interface EmployeeImportRowLike {
  issue?: string;
  existingId?: string | null;
  existingEmployee?: Partial<Record<EmployeeImportField, string | number | null>> | null;
  npk?: string;
  full_name?: string;
  department_id?: string | null;
  position_id?: string | null;
  placement?: string | null;
  transport_distance_km?: number | string | null;
  employment_type?: string | null;
  employment_status?: string | null;
  join_date?: string;
}
export function normalizeEmployeeNpk(value: unknown): string;
export function getEmployeeImportAction(row: EmployeeImportRowLike, mode: EmployeeImportMode, updateFields: EmployeeImportField[]): EmployeeImportAction;
