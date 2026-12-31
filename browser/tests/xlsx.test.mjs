// Run with: node --test browser/tests/*.test.mjs
// fixtures/survey.xlsx was saved by Excel itself. Its table starts in cell B3
// and holds what real files do: dates, a partly bold cell, TRUE and FALSE, a
// formula, #N/A, an empty cell, a blank row, numbers typed as text and a
// hidden sheet.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { load, plain } from "./load.mjs";

const js = load("csv.js", "xlsx.js");
const bytes = new Uint8Array(fs.readFileSync(new URL("fixtures/survey.xlsx", import.meta.url)));

test("reads a workbook saved by Excel, hidden sheets left out", async () => {
  const book = await js.openWorkbook(bytes);
  assert.deepEqual(plain(book.sheets), ["Notes", "Data & more"]);
  const sheet = plain(await book.read("Data & more"));
  assert.equal(sheet.headerRow, 2);
  assert.equal(sheet.rows.length, 61);
  assert.deepEqual(sheet.rows.slice(0, 4), [
    ["visit", "size", "town", "member", "ratio", "code", "answer"],
    ["2026-01-01", "0.5", "Vaal", "FALSE", "0.125", "10", "no"],
    ["2026-01-02", "7.5", "Klerksdorp", "TRUE", "", "11", "yes"],
    ["2026-01-03", "", "<A & B>", "FALSE", "1.25", "12", "no"],
  ]);
});

test("an Excel sheet and a CSV of the same cells give the same columns", async () => {
  const book = await js.openWorkbook(bytes);
  const sheet = await book.read("Data & more");
  const excel = js.parseSheet(sheet, "Data & more");
  const csv = js.parseCsv(sheet.rows.map((row) => row.map((c) => `"${c}"`).join(",")).join("\n"));
  assert.deepEqual(plain(excel.columns), plain(csv.columns));
  assert.deepEqual(plain(excel.columns.map((c) => c.kind)),
    ["category", "number", "category", "category", "number", "number", "category"]);
});

test("dates and times are told apart from amounts", () => {
  assert.equal(js.excelDate(46023, false), "2026-01-01");
  assert.equal(js.excelDate(46023.75, false), "2026-01-01 18:00");
  assert.equal(js.excelDate(0.25, false), "06:00");
  assert.equal(js.excelDate(44561, true), "2026-01-01");
  const styles = (code) => plain(js.dateStyles(`<numFmts><numFmt numFmtId="170" formatCode="${code}"/></numFmts>`
    + '<cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="170"/></cellXfs>'));
  assert.deepEqual(styles("dd mmm yyyy"), [false, true, true]);
  assert.deepEqual(styles("[Red]#,##0.00 &quot;days&quot;"), [false, true, false]);
  assert.deepEqual(styles("General"), [false, true, false]);
});

test("files that cannot be read are refused in plain words", async () => {
  await assert.rejects(js.openWorkbook(bytes.slice(0, 4000)), { message: /could not be read/ });
  assert.ok(js.isExcel(bytes) && !js.isExcel(new TextEncoder().encode("a,b\n1,2")));
  assert.ok(js.isLockedOrOldExcel(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0])));
  assert.throws(() => js.parseSheet({ rows: [], headerRow: 0 }, "Notes"), { message: /"Notes" is empty/ });
});
