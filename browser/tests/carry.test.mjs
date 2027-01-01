// Run with: node --test browser/tests/*.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { load, plain } from "./load.mjs";

const js = load("analysis-common.js", "keep.js", "carry.js");
const entry = (day, over = {}) => ({ kept: `2027-01-${String(day).padStart(2, "0")}T10:00:00.000Z`, file: "heart.csv", target: "sick", rows: 303,
  columns: ["age"], leftOut: ["id"], orderedBy: null, groupedBy: null, model: "Random forest", steps: [], metric: "f1", higher: true,
  score: 0.8, guess: 0.5, evidence: "clear", unseen: 61, ...over });
const file = (results, over = {}) => JSON.stringify({ format: "pipeline-lab-kept-results", version: 1, results, ...over });

test("what is saved opens again unchanged", () => {
  const mine = [entry(1), entry(2, { groupedBy: "patient", evidence: "weak" })];
  assert.deepEqual(plain(js.openKept(js.keptFile(mine, new Date("2027-01-03")))), { entries: mine, unreadable: 0 });
});

test("results are merged by date, without doubles, and the oldest make room", () => {
  const merged = plain(js.mergeKept([entry(1), entry(3)], [entry(2), entry(3), entry(2)]));
  assert.deepEqual(merged.entries.map((e) => e.kept.slice(8, 10)), ["01", "02", "03"]);
  assert.deepEqual([merged.added, merged.already, merged.dropped], [1, 2, 0]);
  const many = Array.from({ length: 50 }, (_, i) => entry(5, { rows: i }));
  const full = js.mergeKept(many, [entry(1), entry(9)]);
  assert.deepEqual([full.entries.length, full.dropped, full.entries[49].kept.slice(8, 10)], [50, 2, "09"]);
  assert.match(js.mergedText(full, 1), /^2 results added\. 1 result could not be read and was left out\. This page keeps 50, so the oldest 2 were removed\.$/);
});

test("other files are refused with a reason", () => {
  for (const [text, reason] of [["age,sex\n1,2", /not a file of kept results/], ["null", /not a file/], ["[]", /not a file/],
    ['{"models":[]}', /full record of one test/], [file([], { version: 2 }), /newer version/], [file([{}]), /None of the results/]]) {
    assert.throws(() => js.openKept(text), reason);
  }
  assert.equal(js.mergedText(js.mergeKept([], js.openKept(file([])).entries), 0), "0 results added.");
});

test("a damaged result is left out, and anything unexpected in one is not taken over", () => {
  const bad = [{ score: "0.9" }, { kept: "soon" }, { metric: "<b>" }, { columns: [{}] }, { steps: "x" }, { orderedBy: {} }, { rows: null }];
  const opened = plain(js.openKept(file([entry(1, { extra: "x", evidence: "<b>" }), ...bad.map((b) => entry(1, b))])));
  assert.equal(opened.unreadable, bad.length);
  assert.deepEqual(opened.entries, [Object.fromEntries(Object.entries(entry(1)).filter(([k]) => k !== "evidence"))]);
});

test("a spreadsheet shows text from someone else's file and does not run it", () => {
  assert.deepEqual(["=1+1", "@x", "age", -2].map((v) => js.plainCell(v)), ["'=1+1", "'@x", "age", -2]);
});
