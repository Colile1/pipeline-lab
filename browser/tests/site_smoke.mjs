// End-to-end check of a finished build, without a browser window:
//   node browser/tests/site_smoke.mjs build/site
// Runs every bundled example through the site's own CSV reader, its packaged
// engine and its copy of browser Python, and prints how long each took.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { load } from "./load.mjs";

const site = path.resolve(process.argv[2] || "build/site");
const csv = load("csv.js");
const started = performance.now();
const seconds = () => ((performance.now() - started) / 1000).toFixed(1);

const { loadPyodide } = await import(pathToFileURL(path.join(site, "runtime", "pyodide.mjs")));
const python = await loadPyodide({ indexURL: path.join(site, "runtime") + path.sep });
await python.loadPackage(["numpy", "pandas", "scipy", "scikit-learn", "pyyaml"], { messageCallback() {} });
python.unpackArchive(new Uint8Array(fs.readFileSync(path.join(site, "data", "engine.zip"))), "zip", { extractDir: "/engine" });
python.runPython("import sys, json; sys.path.insert(0, '/engine')\nimport advisor");
console.log(`runtime ready after ${seconds()} s`);

const page = fs.readFileSync(path.join(site, "check.html"), "utf8");
const examples = [...page.matchAll(/data-example="([^"]+)" data-target="([^"]+)"/g)];
assert.equal(examples.length, 3);
for (const [, name, targetName] of examples) {
  const file = csv.parseCsv(fs.readFileSync(path.join(site, "examples", `${name}.csv`), "utf8"));
  const target = file.columns.find((c) => c.name === targetName);
  const request = {
    columns: file.columns.filter((c) => c !== target && !csv.describeColumn(c).ignore),
    target, task: csv.inferTask(target), include_selection: true,
    models: ["logreg", "svm", "random_forest", "gradient_boosting"], csv: { filename: `${name}.csv` },
  };
  const before = performance.now();
  python.globals.set("request_json", JSON.stringify(request));
  const result = JSON.parse(python.runPython("json.dumps(advisor.run(json.loads(request_json)), allow_nan=False)"));
  const failures = result.models.flatMap((m) => [m.error, ...m.tests.map((t) => t.error)]).filter(Boolean);
  assert.deepEqual(failures, [], `${name}: some tests failed`);
  const best = result.models.find((m) => m.model === result.best_model);
  console.log(`${name}: ${((performance.now() - before) / 1000).toFixed(1)} s, ${result.best_model}, kept `
    + `${best.final.kept.map((k) => k.level).join("+") || "nothing"}, held-out ${JSON.stringify(result.holdout)}`);
  const columns = request.columns.map((c) => ({ ...c, values: c.values.slice(0, 5) }));
  python.globals.set("request_json", JSON.stringify({ columns }));
  const { predictions } = JSON.parse(python.runPython("json.dumps(advisor.predict(json.loads(request_json)), allow_nan=False)"));
  assert.equal(predictions.length, 5, `${name}: predictions are missing`);
  const beats = result.higher_is_better ? (a, b) => a > b : (a, b) => a < b;
  assert.ok(beats(result.holdout.recommended, result.holdout.guess), `${name}: no better than guessing`);
}
console.log(`finished after ${seconds()} s`);
