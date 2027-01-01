// Run with: node --test browser/tests/*.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { load, plain } from "./load.mjs";

const js = load("analysis-common.js", "describe.js", "understand.js");
const classes = (over = {}) => ({ rows: 61, mistakes: { labels: ["no", "yes"], table: [[30, 3], [8, 20]], pooled_correct: 0, ...over } });

test("the sentence names the answer that is missed most, with counts that add up", () => {
  assert.equal(js.mistakesText(classes(), "sick"),
    '50 of the 61 rows set aside were predicted correctly. It does worst on "yes": it found 20 of 28.');
  assert.equal(js.mistakesText({ rows: 5, mistakes: { labels: ["a", "b"], table: [[3, 0], [0, 2]] } }, "x"),
    "5 of the 5 rows set aside were predicted correctly.");
});

test("a good score that was not believed is explained, and only then", () => {
  const note = (evidence, recommended, higher = true) => js.luckyNote({ evidence, higher_is_better: higher, holdout: { recommended, guess: 0.5 } });
  assert.match(note("none", 0.7), /looks like luck/);
  assert.match(note("none", 0.3, false), /looks like luck/);
  assert.deepEqual([note("clear", 0.7), note("weak", 0.7), note("none", 0.4), js.luckyNote({ evidence: "none", holdout: null })], ["", "", "", ""]);
});

test("the table reads across, and pooled answers keep their own count", () => {
  assert.deepEqual(plain(js.mistakesRows(classes()))[1],
    { "Real answer": "yes", "Predicted no": 8, "Predicted yes": 20, "Found correctly": "20 of 28 (71%)" });
  const pooled = { rows: 12, mistakes: { labels: ["a", null], table: [[4, 0], [1, 7]], pooled_correct: 5 } };
  assert.equal(plain(js.mistakesRows(pooled))[1]["Found correctly"], "5 of 8 (63%)");
  assert.match(js.mistakesText(pooled, "x"), /^9 of the 12/);
});

test("number answers are described by the size and lean of the errors", () => {
  const text = (typical, bias) => js.mistakesText({ rows: 9, mistakes: { typical, bias, points: [] } }, "price");
  assert.match(text(4, 0.1), /within 4 of the real "price"\. They run high about as much as low/);
  assert.match(text(4, -2.5), /run low by 2\.5/);
});

test("columns are named only when they clearly matter", () => {
  const column = (name, drop, matters) => ({ name, drop, spread: 0.01, matters });
  assert.equal(js.importanceText([column("a", 0.3, true), column("b", 0.2, true), column("c", 0, false)]),
    'The model clearly relies on "a" and "b". For the other column, any difference could be luck.');
  assert.match(js.importanceText(["a", "b", "c", "d", "e"].map((n) => column(n, 0.1, true))), /"a", "b", "c" and 2 more\.$/);
  assert.match(js.importanceText([column("a", 0.001, false)]), /No single column/);
  assert.equal(plain(js.importanceRows([column("c", -0.02, false)], "classification"))[0]["Score lost when scrambled"], "0.000");
  assert.equal(plain(js.importanceRows([column("c", 9.9901, true)], "regression"))[0]["Error added when scrambled"], "9.99");
});

test("axis numbers are round and stay inside the range", () => {
  assert.deepEqual(plain(js.roundTicks(4.565, 79.4)), [20, 40, 60]);
  assert.deepEqual(plain(js.roundTicks(-1, 1)), [-1, -0.5, 0, 0.5, 1]);
  assert.ok(js.roundTicks(5, 5).length > 0);
});
