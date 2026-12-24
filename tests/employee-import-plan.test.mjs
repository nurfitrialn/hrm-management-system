import test from "node:test";
import assert from "node:assert/strict";
import { getEmployeeImportAction, normalizeEmployeeNpk } from "../lib/employee-import-plan.mjs";

const current = {
  id: "employee-1",
  npk: "P082635",
  full_name: "ABDUL AJIS",
  department_id: "dept-prod",
  position_id: "pos-old",
  placement: "Plant 2",
  transport_distance_km: 8.5,
  employment_type: "DAILY",
  employment_status: "ACTIVE",
  join_date: "2026-08-19"
};
const row = (overrides = {}) => ({
  npk: "P082635",
  full_name: current.full_name,
  department_id: current.department_id,
  position_id: current.position_id,
  placement: current.placement,
  transport_distance_km: String(current.transport_distance_km),
  employment_type: current.employment_type,
  employment_status: current.employment_status,
  join_date: current.join_date,
  existingId: current.id,
  existingEmployee: current,
  issue: "",
  ...overrides
});

test("normalizes NPK case and whitespace before matching", () => {
  assert.equal(normalizeEmployeeNpk("  p082635 "), "P082635");
});

test("registered NPK with changed position becomes UPDATE when position is selected", () => {
  assert.equal(getEmployeeImportAction(row({ position_id: "pos-new" }), "UPSERT", ["position_id"]), "UPDATE");
});

test("changing an unselected field does not create an update", () => {
  assert.equal(getEmployeeImportAction(row({ department_id: "dept-eng" }), "UPSERT", ["position_id"]), "UNCHANGED");
});

test("department-only changes are detected when department is selected", () => {
  assert.equal(getEmployeeImportAction(row({ department_id: "dept-eng" }), "UPSERT", ["department_id"]), "UPDATE");
});

test("same values are classified as UNCHANGED", () => {
  assert.equal(getEmployeeImportAction(row(), "UPSERT", ["position_id"]), "UNCHANGED");
});

test("existing NPK is skipped in insert-only mode", () => {
  assert.equal(getEmployeeImportAction(row({ position_id: "pos-new" }), "INSERT_ONLY", ["position_id"]), "SKIP");
});

test("new NPK is skipped in update-only mode", () => {
  assert.equal(getEmployeeImportAction({ issue: "" }, "UPDATE_ONLY", ["position_id"]), "SKIP");
});

test("new NPK is INSERT in upsert mode", () => {
  assert.equal(getEmployeeImportAction({ issue: "", npk: "P000001" }, "UPSERT", ["position_id"]), "INSERT");
});

test("invalid rows are ERROR regardless of import mode", () => {
  assert.equal(getEmployeeImportAction(row({ issue: "Jabatan tidak ditemukan" }), "UPSERT", ["position_id"]), "ERROR");
});

test("existing row without its database snapshot is not treated as a valid UPDATE", () => {
  assert.equal(getEmployeeImportAction({ existingId: "employee-1", issue: "" }, "UPSERT", ["position_id"]), "ERROR");
});

test("transport distance changes are detected only when selected", () => {
  assert.equal(getEmployeeImportAction(row({ transport_distance_km: "12.5" }), "UPSERT", ["transport_distance_km"]), "UPDATE");
  assert.equal(getEmployeeImportAction(row({ transport_distance_km: "8.5" }), "UPSERT", ["transport_distance_km"]), "UNCHANGED");
});
