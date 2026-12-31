// Run with: node --test browser/tests/*.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { load, plain } from "./load.mjs";

const js = load("csv.js", "dates.js", "groups.js");
const count = (n, make) => Array.from({ length: n }, (_, i) => make(i));
const find = (columns, target = "y") => plain(js.groupColumns(Object.entries(columns).map(([name, values]) => ({ name, values,
  kind: values.every((v) => v === null || typeof v === "number") ? "number" : "category" })), target));
const likely = (columns) => find(columns).filter((c) => c.likely).map((c) => c.name);

test("headings that name a person, place or thing are recognised, and measurements are not", () => {
  for (const name of ["patient", "Patient ID", "patientId", "farm_no", "id", "STUDENT NUMBER", "school"]) assert.ok(js.namesAGroup(name), name);
  for (const name of ["age", "student_age", "number", "code", "patients_seen", "paid", "", "2020"]) assert.ok(!js.namesAGroup(name), name);
});

test("a repeating ID is pointed out, as text or as numbers", () => {
  assert.deepEqual(find({ patient: count(60, (i) => `P${i % 20}`), y: count(60, () => 1) }),
    [{ name: "patient", groups: 20, rows: 60, likely: true }]);
  assert.deepEqual(likely({ id: count(60, (i) => i % 20) }), ["id"]);
  assert.deepEqual(likely({ tag: count(400, (i) => `t${i % 80}`) }), ["tag"]);
});

test("columns that cannot group, or probably do not, are not pointed out", () => {
  assert.deepEqual(find({ id: count(60, (i) => i), patient: count(60, (i) => `P${i % 4}`), school: count(60, (i) => (i % 20) + 0.5) }), []);
  assert.deepEqual(likely({ town: count(60, (i) => `T${i % 6}`), day: count(400, (i) => `2026-0${1 + i % 9}-${10 + i % 15}`) }), []);
  // One accidental repeat is not a pattern, but the visitor may still choose the column.
  assert.deepEqual(find({ id: count(60, (i) => Math.min(i, 58)) }).map((c) => c.likely), [false]);
  assert.deepEqual(find({ patient: count(60, (i) => i % 20) }, "patient"), []);
});
