// Run with: node --test browser/tests/*.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { load, plain } from "./load.mjs";

const js = load("analysis-common.js", "describe.js", "understand.js", "report.js");

const test1 = (component, level, mean, kept) => ({ component, level, error: null, mean, gain: mean - 0.7, wins: kept ? 5 : 2,
  folds: 5, kept, identical: false, standard_error: 0.01, notes: [] });
const result = (over = {}) => ({
  task: "classification", metric: "f1", higher_is_better: true, folds: 5, rows_supplied: 303, rows_used: 303, rows_tested: 242,
  changes: { scaling: ["standard"], imputation: ["knn"] }, guess: 0.353, best_model: "svm",
  models: [
    { model: "svm", error: null, plain: { mean: 0.7, sd: 0.05, notes: [] },
      tests: [test1("scaling", "standard", 0.811, true), test1("imputation", "knn", 0.702, false)],
      final: { kept: [{ component: "scaling", level: "standard" }], mean: 0.811, sd: 0.044 } },
    { model: "random_forest", error: null, plain: { mean: 0.79, sd: 0.03, notes: [] }, tests: [], final: { kept: [], mean: 0.79, sd: 0.03 } },
  ],
  holdout: { rows: 61, recommended: 0.836, plain: 0.734, guess: 0.351 }, code: "print('<b>')", versions: { "scikit-learn": "1.8.0" }, ...over,
});
const context = (over = {}) => ({ filename: "heart.csv", target: "sick", numeric: 6, categorical: 7, leftOut: [], copiesLeftOut: 0,
  findings: [], verdict: "Use it.", date: "31 December 2026", ...over });

test("the methods text states what was done, with the result's own numbers", () => {
  const text = js.methodsText(result(), context({ copiesLeftOut: 1, leftOut: ["id"] }));
  for (const part of [/303 rows with a known value of "sick"/, /13 columns \(six numeric and seven categorical\)/,
    /one exact copy of earlier rows had been removed/, /One column was left out: id\./, /A fifth of the rows \(61\)/, /stratified by class/,
    /The remaining 242 rows were used in stratified five-fold/, /macro-averaged F1/, /scikit-learn 1\.8\.0/,
    /standardisation and k-nearest-neighbour imputation/, /at least four of the five folds/, /not a significance test/]) assert.match(text, part);
  assert.doesNotMatch(text, /undefined|NaN|logistic|null/);
});

test("regression, one model, no holdout and nothing to change also read correctly", () => {
  const one = result({ task: "regression", higher_is_better: false, changes: {}, holdout: null, best_model: "logreg", rows_supplied: 5000, rows_used: 2000,
    models: [{ model: "logreg", error: null, plain: { mean: 10.5, sd: 1, notes: [] }, tests: [], final: { kept: [], mean: 10.5, sd: 1 } }] });
  const only = context({ numeric: 1, categorical: 0 });
  const text = `${js.methodsText(one, only)} ${js.resultsText(one, only)}`;
  for (const part of [/described by one numeric column\./, /random sample of 2.000 rows/, /Linear regression was fitted/, /root mean squared error/,
    /No rows were set aside/, /always predicting the mean/]) assert.match(text, part);
  assert.doesNotMatch(text, /undefined|NaN|stratified|set aside at random|one binary column/);
});

test("the results text names the kept change and the untouched rows", () => {
  const text = js.resultsText(result(), context());
  assert.match(text, /a support vector machine with standardisation \(macro-F1 0\.811, standard deviation 0\.044 over five folds\)/);
  assert.match(text, /61 rows set aside it scored 0\.836, against 0\.734 .*scored 0\.351/);
});

test("the report shows every score and cannot run anything from the file", () => {
  const nasty = '<img src=x onerror="alert(1)">';
  const html = js.buildReport(result(), context({ filename: nasty, target: nasty, leftOut: [nasty], verdict: nasty,
    findings: [{ level: "fix", title: nasty, why: nasty }] }));
  assert.ok(!html.includes("<img") && !html.includes("<b>"));
  for (const number of ["0.811", "0.836", "0.734", "0.351", "0.790", "0.044", "+0.111", "5 of 5"]) assert.ok(html.includes(number), number);
  assert.doesNotMatch(html, /undefined|NaN|<script|<[^>]* src=|https?:\/\/(?!colile1)/i);
});

test("a test in date order is never described as mixed", () => {
  const byDate = { column: "day", span: ["1 March 2025", "9 May 2026"], undated: 2 };
  const text = js.buildReport(result({ ordered: true }), context({ byDate }));
  for (const part of ["from 1 March 2025 to 9 May 2026", "two rows without a readable date", "The latest fifth", "forward-chaining folds"]) {
    assert.ok(text.includes(part), part);
  }
  assert.doesNotMatch(text, /shuffled|at random|stratified/);
});

test("a grouped test says so, and is never described as plain shuffling", () => {
  const text = js.buildReport(result({ groups: { tested: 48, set_aside: 12 } }),
    context({ byGroup: { column: "patient", groups: 60, ungrouped: 1 } }));
  for (const part of ["60 groups, identified by &#34;patient&#34;", "one row without a group", "61 rows from 12 groups",
    "stratified grouped five-fold", "scores are about new groups"]) assert.ok(text.includes(part), part);
  assert.doesNotMatch(text, /shuffled rows|set aside at random|undefined/);
});

test("the guess a model is compared with is named as what it was", () => {
  assert.match(js.resultsText(result({ guess_kind: "random" }), context()), /guessing at random in the proportions of the classes scored 0\.351/);
  assert.match(js.buildReport(result({ guess_kind: "random" }), context()), /Guessing at random/);
  assert.match(js.buildReport(result({ guess_kind: "same" }), context()), /Always giving the most common answer/);
});

test("mistakes and columns are in the report", () => {
  const full = result({ importance: [{ name: "<age>", drop: 0.12, spread: 0.01, matters: true }] });
  full.holdout.mistakes = { labels: ["no", "yes"], table: [[30, 3], [8, 20]], pooled_correct: 0 };
  const html = js.buildReport(full, context());
  for (const part of ["50 of the 61 rows", "20 of 28 (71%)", "&#60;age&#62;", "0.120"]) assert.ok(html.includes(part), part);
});

test("the summary of the data is in the report", () => {
  const html = js.buildReport(result(), context({ summary: [[{ Column: "age", Mean: "54.44" }], []] }));
  assert.match(html, /The data<\/h2><table>.*age.*54\.44/);
});

test("a model that failed is left out rather than breaking the report", () => {
  const broken = result();
  broken.models.push({ model: "logreg", error: "ValueError: no", plain: null, tests: [], final: null });
  assert.doesNotMatch(js.buildReport(broken, context()) + plain(js.methodsText(broken, context())), /ogistic|undefined/);
});
