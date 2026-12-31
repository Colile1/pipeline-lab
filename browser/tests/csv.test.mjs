// Run with: node --test browser/tests/*.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { load, plain } from "./load.mjs";

const csv = load("csv.js");
const parse = (text) => plain(csv.parseCsv(text));

test("reads quotes, blank cells and question marks", () => {
  const file = parse('\uFEFFname,size\r\n"Smith, ""J""",1.5\r\n?,\r\n');
  assert.deepEqual(file.columns, [
    { name: "name", kind: "category", values: ['Smith, "J"', null] },
    { name: "size", kind: "number", values: [1.5, null] },
  ]);
});

test("reads South African Excel files: semicolons and decimal commas", () => {
  const file = parse("price;town\n1,5;Vaal\n2;Klerksdorp\n");
  assert.equal(file.delimiter, ";");
  assert.equal(file.decimal, ",");
  assert.deepEqual(file.columns[0], { name: "price", kind: "number", values: [1.5, 2] });
});

for (const [name, text, message] of [
  ["one column", "a\n1\n", /Only one column/],
  ["no rows", "a,b\n", /no data rows/],
  ["repeated names", "a,a\n1,2\n", /both called "a"/],
  ["blank name", "a,\n1,2\n", /no name/],
  ["uneven row", "a,b\n1,2\n1,2,3\n", /Data row 2 has 3 cells/],
  ["open quote", 'a,b\n"1,2\n', /never closed/],
]) test(`refuses a file with ${name}`, () => assert.throws(() => csv.parseCsv(text), { message }));

const column = (kind, values) => ({ name: "x", kind, values });
const count = (n, make) => Array.from({ length: n }, (_, i) => make(i));

test("ignores columns that cannot help, and says why", () => {
  const reason = (c) => csv.describeColumn(c).ignore;
  assert.match(reason(column("number", count(30, () => 1))), /same/);
  assert.match(reason(column("number", count(30, (i) => i + 1))), /row number/);
  assert.match(reason(column("category", count(30, (i) => `id${i}`))), /every value is different/);
  assert.match(reason(column("category", count(200, (i) => `c${i % 60}`))), /too many/);
  assert.equal(reason(column("number", count(30, (i) => i * i))), "");
});

test("tells categories from numbers the way the full app does", () => {
  assert.equal(csv.inferTask(column("category", ["a", "b"])), "classification");
  assert.equal(csv.inferTask(column("number", [0, 1, 1, null])), "classification");
  assert.equal(csv.inferTask(column("number", [0.5, 1])), "regression");
  assert.equal(csv.inferTask(column("number", count(30, (i) => i))), "regression");
});

test("profile measures gaps and unequal scales", () => {
  const features = [column("number", [1, 2, 3, null]), column("number", [1, 2, 3, 4]),
    column("number", [1e4, 2e4, 3e4, 4e4]), column("category", ["a", "b", "a", "b"])];
  const facts = csv.profile(features, { values: [1, 2, 3, 4] });
  assert.equal(facts.missingShare, 1 / 16);
  assert.ok(facts.numericMissing && facts.scaleRatio > 1000);
});

test("effects are summarised per option, best first, for the closest gap rate only", () => {
  const effect = (option, dataset, gain, missing_rate = null, choice = "scaling") =>
    ({ choice, option, model: "svm", dataset, task: "classification", gain, missing_rate });
  const query = { choice: "scaling", model: "svm", task: "classification", similar: ["d1"] };
  const rows = plain(csv.summariseEffects([effect("a", "d1", -1), effect("a", "d2", 3), effect("b", "d1", 5)], query));
  assert.deepEqual(rows.map((r) => [r.option, r.typical, r.helped, r.total, r.similarHelped, r.similarTotal]),
    [["b", 5, 1, 1, 1, 1], ["a", 1, 1, 2, 0, 1]]);
  const gaps = [effect("knn", "d1", 1, 0.05, "imputation"), effect("knn", "d1", 9, 0.3, "imputation")];
  assert.equal(csv.summariseEffects(gaps, { ...query, choice: "imputation", missingRate: 0.3 })[0].typical, 9);
});

test("the bundled examples load and name their targets correctly", () => {
  const page = fs.readFileSync(new URL("../../frontend/templates/check.html", import.meta.url), "utf8");
  const examples = [...page.matchAll(/data-example="([^"]+)" data-target="([^"]+)"/g)];
  assert.equal(examples.length, 3);
  examples.forEach(([, name, target]) => {
    const file = csv.parseCsv(fs.readFileSync(new URL(`../examples/${name}.csv`, import.meta.url), "utf8"));
    assert.ok(file.columns.some((c) => c.name === target), `${name} has no ${target}`);
  });
});
