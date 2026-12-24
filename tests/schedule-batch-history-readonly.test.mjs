import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../components/shift-schedule.tsx", import.meta.url), "utf8");

test("only rows owned by the selected batch can be edited in the history detail", () => {
  assert.match(source, /showBatchEditor&&row\.batch_id===selectedBatch\.id/);
  assert.match(source, /Jadwal dari batch lain atau Legacy ditampilkan sebagai referensi dan bersifat hanya-baca/);
});

test("revision submission rejects any edit whose schedule id is not owned by the selected batch", () => {
  const start = source.indexOf("async function saveBatchRevision");
  const end = source.indexOf("const filteredScheduleBatches", start);
  const fn = source.slice(start, end);
  assert.match(fn, /batchDetailRows\.filter\(\(row:any\)=>row\.batch_id===selectedBatch\.id\)/);
  assert.match(fn, /edits\.length!==Object\.keys\(batchEditRows\)\.length/);
  assert.match(fn, /Revisi hanya dapat dilakukan pada jadwal yang benar-benar terhubung dengan batch ini/);
});

test("revision payload is limited to verified batch-owned rows", () => {
  const start = source.indexOf("async function saveBatchRevision");
  const end = source.indexOf("const filteredScheduleBatches", start);
  const fn = source.slice(start, end);
  assert.match(fn, /const changes=edits\.map/);
  assert.doesNotMatch(fn, /const changes=Object\.entries\(batchEditRows\)/);
});
