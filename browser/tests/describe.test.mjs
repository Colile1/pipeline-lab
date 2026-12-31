// Run with: node --test browser/tests/*.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { load, plain } from "./load.mjs";

const js = load("csv.js", "describe.js");
const example = new URL("../examples/heart-disease.csv", import.meta.url);

test("the summary equals the one pandas gives", (t) => {
  const python = process.env.PYTHON || "python";
  const script = "import json,sys,pandas as pd\nd=pd.read_csv(sys.argv[1],na_values=['?']).select_dtypes('number').describe()\nprint(d.to_json())";
  const run = spawnSync(python, ["-c", script, fileURLToPath(example)], { encoding: "utf8" });
  if (run.status !== 0) { t.skip("pandas is not installed here"); return; }
  const theirs = JSON.parse(run.stdout);
  const ours = js.describeData(js.parseCsv(fs.readFileSync(example, "utf8")).columns).numbers;
  assert.equal(ours.length, Object.keys(theirs).length);
  for (const c of ours) {
    const want = theirs[c.name];
    for (const [key, name] of [["count", "count"], ["mean", "mean"], ["sd", "std"], ["min", "min"], ["q1", "25%"],
      ["median", "50%"], ["q3", "75%"], ["max", "max"]]) assert.ok(Math.abs(c[key] - want[name]) < 1e-6, `${c.name} ${key}: ${c[key]} and ${want[name]}`);
  }
});

test("categories are counted, with blanks kept apart", () => {
  const { categories } = plain(js.describeData([{ name: "t", kind: "category", values: ["b", "a", null, "b", 1] }]));
  assert.deepEqual(categories, [{ name: "t", count: 4, missing: 1, distinct: 3, top: [["b", 2], ["1", 1], ["a", 1]] }]);
  const [, [row]] = plain(js.summaryRows({ numbers: [], categories }));
  assert.equal(row["Most common"], "b (2, 50.0%); 1 (1, 25.0%); a (1, 25.0%)");
});

test("empty and one-value columns do not break it", () => {
  const { numbers } = js.describeData([{ name: "a", kind: "number", values: [null, null] }, { name: "b", kind: "number", values: [3, null] }]);
  const rows = plain(js.summaryRows({ numbers, categories: [] })[0]);
  assert.deepEqual([rows[0].Mean, rows[1].Mean, rows[1]["Standard deviation"]], ["-", "3", "-"]);
});
