import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../components/attendance-analysis.tsx", import.meta.url), "utf8");
const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));

test("attendance report exports use the installed xlsx library", () => {
  assert.ok(pkg.dependencies.xlsx, "xlsx must already be declared as a dependency");
  assert.match(source, /import \* as XLSX from "xlsx"/);
  assert.equal((source.match(/XLSX\.writeFile\(/g) || []).length, 2);
});

test("detail and calendar exports create separate Excel worksheets and xlsx filenames", () => {
  assert.match(source, /book_append_sheet\(wb,ws,"Rincian Absensi"\)/);
  assert.match(source, /reportTab==="overall"\?"Absensi Keseluruhan":"Rekap Kalender"/);
  assert.match(source, /laporan-absensi-"\+from\+"-"\+to\+"\.xlsx/);
  assert.match(source, /rekap-kalender-absensi-/);\n  assert.match(source, /laporan-absensi-keseluruhan-/);
});

test("attendance export buttons identify Excel format", () => {
  assert.equal((source.match(/Ekspor Excel \(\.xlsx\)/g) || []).length, 2);
  assert.doesNotMatch(source, /Ekspor Matriks CSV|Ekspor CSV/);
});
