// Run with: node --test browser/tests/*.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { load, plain } from "./load.mjs";

const js = load("dates.js");
const read = (...values) => plain(js.readDates(values, 2026));
const iso = (...values) => read(...values).times.map((t) => (t === null ? null : new Date(t).toISOString().slice(0, 16)));

test("day or month first is settled by the values, and admitted when it is not", () => {
  assert.equal(read("03/04/2026", "13/04/2026").order, "day first");
  assert.equal(read("03/04/2026", "04/13/2026").order, "month first");
  assert.deepEqual([read("03/04/2026").order, read("03/04/2026").assumed], ["day first", true]);
  assert.deepEqual([read("2026-04-03").order, read("2026-04-03").assumed], ["year first", false]);
  assert.equal(js.readDates(["13/04/2026", "04/13/2026"]), null);
  assert.equal(js.readDates(["2026-04-03", "03/04/2026"]), null);
});

test("dates, times and short years are read, and impossible days are not", () => {
  assert.deepEqual(iso("13/04/2026", "3.4.26 14:05", null), ["2026-04-13T00:00", "2026-04-03T14:05", null]);
  assert.deepEqual(iso("2026/1/5 02:30:10 PM", "2026-01-05T12:00 am"), ["2026-01-05T14:30", "2026-01-05T00:00"]);
  assert.deepEqual(iso("31/02/2026", "28/02/99"), [null, "1999-02-28T00:00"]);
});

test("rows sort from oldest to newest, ties keep their place and undated rows go", () => {
  assert.deepEqual(plain(js.dateOrder([30, 10, null, 20, 10])), [1, 4, 3, 0]);
  assert.deepEqual(plain(js.dateSpan(read("05/01/2026", "20/03/2025").times)), ["20 March 2025", "5 January 2026"]);
});

test("only whole columns of dates count as dates", () => {
  const is = (...values) => js.isDate({ kind: "category", values });
  assert.ok(is("2026-01-01", null) && is("1/2/26"));
  assert.ok(!is("2026-01-01", "soon") && !is(null) && !is("10-11-12-13") && !is("555-12-1234"));
});
