import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../components/overtime-management.tsx", import.meta.url), "utf8");

test("holiday fingerprint candidates preserve department and position from normalized employee master", () => {
  assert.match(source, /employee:\{npk:emp\.npk,full_name:emp\.full_name,departments:emp\.departments\|\|null,positions:emp\.positions\|\|null\}/);
});
