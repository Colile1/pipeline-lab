// Run with: node --test browser/tests/*.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { load, plain } from "./load.mjs";

const js = load("analysis-common.js", "keep.js");
const memory = () => {
  const held = new Map();
  return { getItem: (k) => held.get(k) ?? null, setItem: (k, v) => held.set(k, v), removeItem: (k) => held.delete(k), held };
};
const result = (over = {}) => ({ metric: "f1", higher_is_better: true, rows_used: 303, best_model: "svm", guess: 0.3,
  models: [{ model: "svm", final: { mean: 0.8 } }], holdout: { rows: 61, recommended: 0.836, guess: 0.351 }, ...over });
const context = (over = {}) => ({ filename: "heart.csv", target: "sick", columns: ["age", "sex"], leftOut: ["id"], orderedBy: null,
  model: "Support vector machine", steps: ["standard scaling"], now: new Date("2026-12-31T10:00:00Z"), ...over });

test("an entry holds names and scores, and says which rows the score came from", () => {
  const entry = plain(js.keptEntry(result(), context()));
  assert.deepEqual([entry.score, entry.guess, entry.unseen], [0.836, 0.351, 61]);
  const small = js.keptEntry(result({ holdout: null }), context());
  assert.deepEqual([small.score, small.guess, js.keptRow(small).Rows], [0.8, 0.3, 303]);
  assert.equal(js.keptRow(entry).Rows, "303, 61 unseen");
  const named = (evidence) => js.keptRow(js.keptEntry(result({ evidence }), context()))["Best model"];
  assert.match(named("none"), /not better than guessing/);
  assert.match(named("weak"), /could be luck/);
  assert.match(named("clear"), /scaling$/);
  const order = (over) => js.keptRow(js.keptEntry(result(), context(over))).Order;
  assert.deepEqual([order(), order({ orderedBy: "day" }), order({ groupedBy: "patient" })], ["mixed", "by day", "patient together"]);
  assert.equal(js.keptRow(entry)["Best model"], "Support vector machine, standard scaling");
});

test("what is kept comes back, the oldest go first, and removing all leaves nothing behind", () => {
  const store = memory();
  const many = Array.from({ length: 53 }, (_, i) => js.keptEntry(result({ rows_used: i }), context()));
  js.writeKept(store, many);
  const back = js.readKept(store);
  assert.deepEqual([back.length, back[0].rows, back[49].rows], [50, 3, 52]);
  js.writeKept(store, []);
  assert.equal(store.held.size, 0);
});

test("damaged storage is ignored and blocked storage is explained", () => {
  const store = memory();
  for (const bad of ["{", "7", '[null,{"file":"x"}]']) {
    store.held.set("pipeline-lab-kept-1", bad);
    assert.deepEqual(plain(js.readKept(store)), []);
  }
  const blocked = { getItem() { throw new Error("no"); }, setItem() { throw new Error("no"); } };
  assert.deepEqual(plain(js.readKept(blocked)), []);
  assert.throws(() => js.writeKept(blocked, [js.keptEntry(result(), context())]), /does not allow/);
});

test("only results for the same file, answer and score share a table", () => {
  const entries = [context(), context({ target: "age" }), context()].map((c) => js.keptEntry(result(), c));
  assert.deepEqual(plain(js.keptGroups(entries)).map((g) => g.length), [2, 1]);
});
