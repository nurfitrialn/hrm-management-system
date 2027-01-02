import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../components/overtime-management.tsx", import.meta.url), "utf8");

test("overtime employee query includes department and position foreign keys", () => {
  assert.match(source, /select\("id,npk,full_name,placement,department_id,position_id,departments\(name\),positions\(name\)"\)/);
});

test("overtime module loads department and position lookup tables", () => {
  assert.match(source, /from\("departments"\)\.select\("id,name"\)/);
  assert.match(source, /from\("positions"\)\.select\("id,name"\)/);
});

test("missing embedded organization relations fall back to employee foreign keys", () => {
  assert.match(source, /departmentById\.get\(employee\.department_id\)/);
  assert.match(source, /positionById\.get\(employee\.position_id\)/);
});

test("attendance and overtime employee relations include IDs for master-data fallback", () => {
  assert.match(source, /employee:employees\(id,npk,full_name,placement,department_id,position_id,departments\(name\),positions\(name\)\)/);
  assert.match(source, /normalizeEmployeeRelation\(row\.employee\)/);
});
