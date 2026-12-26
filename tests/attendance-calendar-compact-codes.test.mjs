import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../components/attendance-analysis.tsx", import.meta.url), "utf8");

test("monthly calendar keeps compact status display mappings", () => {
  for (const mapping of [
    /"HADIR":"H"/, /"CUTI-THN":"CT"/, /"CUTI-SP":"CS"/,
    /"IZIN":"I"/, /"SAKIT-TANPA-SKD":"S"/, /"ALFA":"A"/
  ]) assert.match(source, mapping);
  assert.match(source, /"SKD"/);
});

test("Sunday is always rendered as LIBUR and OFF is reserved for scheduled Monday-Saturday", () => {
  assert.match(source, /getDay\(\)===0\)return "LIBUR"/);
  assert.match(source, /OFF is only displayed on scheduled days Monday-Saturday/);
});

test("approved overtime calendar labels are numeric hours without j or m suffix", () => {
  assert.match(source, /return String\(Math\.floor\(total\/60\)\)/);
  assert.match(source, /angka = durasi lembur disetujui\/dibayar dalam jam/);
});

test("calendar tooltips retain full status descriptions and overtime minutes", () => {
  assert.match(source, /title=\{emp\.full_name\+" · "\+date\+" · "\+fullLabel\}/);
  assert.match(source, /Lembur disetujui\/dibayar/);
});

test("calendar legend documents the compact codes", () => {
  for (const label of ["H = hadir", "CT = cuti tahunan", "CS = cuti spesial", "I = izin", "S = sakit tanpa SKD", "SKD =", "A = alfa", "OFF =", "LIBUR ="]) {
    assert.ok(source.includes(label), "missing legend item: " + label);
  }
});

test("sub-hour overtime does not replace the daily attendance status with zero", () => {
  assert.match(source, /overtimeMinutes>0&&overtimeHours>0\?String\(overtimeHours\):baseCode/);
});
