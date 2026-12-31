// Run with: node --test browser/tests/*.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { load, plain } from "./load.mjs";

const js = load("csv.js", "dates.js", "groups.js", "health.js");
const count = (n, make) => Array.from({ length: n }, (_, i) => make(i));
// Repeatable numbers that look random, so a failure can be reproduced.
const noise = (i, k = 1) => { const x = Math.sin(i * 12.9898 * k + k) * 43758.5453; return x - Math.floor(x); };

/** Findings for a table given as {column: values}; the last column is the answer. */
function check(table, options = {}) {
  const columns = Object.entries(table).map(([name, values]) => ({
    name, values, kind: values.every((v) => v === null || typeof v === "number") ? "number" : "category" }));
  const target = columns[columns.length - 1];
  const uses = Object.fromEntries(columns.map((c) => [c.name, js.describeColumn(c).ignore ? "ignore" : c.kind]));
  return plain(js.inspect({ columns }, { uses, targetName: target.name, task: js.inferTask(target), ...options }));
}
const titles = (found) => found.map((f) => f.title).join("\n");
const clean = (n = 200) => ({ a: count(n, (i) => noise(i)), b: count(n, (i) => noise(i, 2)),
  y: count(n, (i) => (noise(i) + noise(i, 3) > 1 ? "yes" : "no")) });

test("clean data raises nothing", () => assert.deepEqual(check(clean()), []));

test("finds a category that gives the answer away, and offers to leave it out", () => {
  const data = clean();
  const found = check({ outcome: data.y.map((v) => (v === "yes" ? "treated" : "sent home")), ...data });
  assert.match(titles(found), /"outcome" almost gives the answer away/);
  assert.deepEqual([found[0].level, found[0].action, found[0].column], ["fix", "ignore", "outcome"]);
});

test("finds a number, and a blank, that give the answer away", () => {
  const data = clean(400);
  assert.match(titles(check({ code: data.y.map((v, i) => (v === "yes" ? 5 : 0) + noise(i, 7)), ...data })), /"code" almost/);
  assert.match(titles(check({ paid_on: data.y.map((v, i) => (v === "yes" ? noise(i, 9) : null)), ...data })), /"paid_on" almost/);
});

test("finds a leak spread over many rare codes, as in the original horse data", () => {
  const data = clean(300);
  const site = data.y.map((v, i) => (v === "yes" ? 1000 + Math.floor(3000 * noise(i, 13)) : 0));
  assert.match(titles(check({ site, ...data })), /"site" almost gives the answer away/);
});

test("finds the answer in other units", () => {
  const y = count(200, (i) => 10 * noise(i));
  assert.match(titles(check({ a: count(200, (i) => noise(i, 2)), cm: y.map((v) => 2.54 * v), y })), /"cm" almost/);
});

test("a useful column is not called a leak, and neither is an ID used as a category", () => {
  const data = clean(400);
  const good = data.y.map((v, i) => (noise(i, 11) < 0.85 ? v : "unsure"));
  assert.doesNotMatch(titles(check({ good, ...data })), /gives the answer away/);
  const id = { name: "id", kind: "category", values: count(400, (i) => `p${i}`) };
  assert.ok(js.answerShare(id, data.y, "classification") <= 0);
});

test("the bundled examples raise no false alarm about a leaked answer", () => {
  const page = fs.readFileSync(new URL("../../frontend/templates/check.html", import.meta.url), "utf8");
  for (const [, name, target] of page.matchAll(/data-example="([^"]+)" data-target="([^"]+)"/g)) {
    const file = js.parseCsv(fs.readFileSync(new URL(`../examples/${name}.csv`, import.meta.url), "utf8"));
    const column = file.columns.find((c) => c.name === target);
    const uses = Object.fromEntries(file.columns.map((c) => [c.name, js.describeColumn(c).ignore ? "ignore" : c.kind]));
    const found = plain(js.inspect(file, { uses, targetName: target, task: js.inferTask(column) }));
    console.log(`${name}:\n  ${titles(found).replaceAll("\n", "\n  ")}`);
    assert.doesNotMatch(titles(found), /gives the answer away/, name);
  }
});

test("finds copies, says when they are left out, and finds contradictions", () => {
  const data = clean();
  Object.keys(data).forEach((k) => data[k].push(data[k][0], data[k][1]));
  assert.match(titles(check(data)), /2 rows are an exact copy/);
  assert.match(titles(check(data, { dropRepeats: true })), /2 repeated rows are left out/);
  data.y[200] = data.y[0] === "yes" ? "no" : "yes";
  assert.match(titles(check(data)), /1 set of facts has more than one answer/);
});

test("finds small groups, few rows and many columns", () => {
  const data = clean();
  assert.match(titles(check({ ...data, y: data.y.map((v, i) => (i < 3 ? "rare" : v)) })), /fewer than 7 rows: "rare"/);
  assert.match(titles(check({ ...data, y: data.y.map((v, i) => (i < 12 ? "rare" : "usual")) })), /Only 12 of 200 rows/);
  assert.match(titles(check(clean(30))), /Only 30 rows have an answer/);
  const wide = Object.fromEntries(count(9, (c) => [`w${c}`, count(60, (i) => noise(i, c + 20))]));
  assert.match(titles(check({ ...wide, y: count(60, (i) => (noise(i, 5) > 0.5 ? "a" : "b")) })), /9 columns for only 60 rows/);
});

test("finds values that quietly mean something else", () => {
  const data = clean();
  assert.match(titles(check({ age: data.a.map((v, i) => (i % 20 ? 20 + 40 * v : 999)), ...data })), /999 in "age" may mean "missing"/);
  assert.match(titles(check({ dose: data.a.map((v, i) => (i % 40 ? String(Math.round(9 * v)) : "unknown")), ...data })), /"dose" looks like numbers/);
  assert.match(titles(check({ sex: data.a.map((v, i) => ["Male", "male", "Female"][i % 3]), ...data })), /"sex" spells the same value/);
  assert.match(titles(check({ gone: data.a.map((v, i) => (i % 4 ? null : v)), ...data })), /"gone" is 75% empty/);
  assert.match(titles(check({ twin: data.a, ...data })), /"a" is a copy of "twin"/);
  assert.match(titles(check({ day: count(200, (i) => `2026-01-${1 + (i % 28)}`), ...data })), /The rows have dates: "day"/);
});

test("dates offer a test in date order, say what was read, and are refused when mixed", () => {
  const data = { a: count(200, (i) => noise(i, 1)), y: count(200, (i) => (noise(i, 2) > 0.5 ? "a" : "b")) };
  const find = (day, extra) => plain(check({ day: count(200, day), ...data }, extra)).find((f) => f.column === "day" && /date/i.test(f.title));
  const clear = find((i) => `${1 + (i % 28)}/03/2026`);
  assert.equal(clear.action, "order");
  assert.match(clear.why, /from 1 March 2026 to 28 March 2026\.$/);
  assert.match(find((i) => `0${1 + (i % 9)}/03/2026`).why, /the day was assumed/);
  assert.equal(find((i) => (i % 2 ? "13/01/2026" : "01/13/2026")).action, undefined);
  assert.match(find((i) => `${1 + (i % 28)}/03/2026`, { orderedBy: "day" }).title, /will run in date order/);
});

test("a repeating ID offers to keep its rows together, and is then still checked for spelling", () => {
  const data = { patient: count(200, (i) => (i === 7 ? "p7" : `P${i % 40}`)), a: count(200, (i) => noise(i, 1)),
    y: count(200, (i) => (noise(i, 2) > 0.5 ? "a" : "b")) };
  const offer = check(data).find((f) => f.action === "group");
  assert.match(offer.title, /may belong together, by "patient"/);
  const uses = { patient: "ignore", a: "number", y: "category" };
  const after = check(data, { groupedBy: "patient", uses });
  assert.match(titles(after), /"patient" will be kept together/);
  assert.match(titles(after), /"patient" spells the same value/);
});

test("a large file is checked in seconds", () => {
  const n = 100000;
  const data = { ...Object.fromEntries(count(12, (c) => [`w${c}`, count(n, (i) => noise(i, c + 1))])),
    y: count(n, (i) => (noise(i, 50) > 0.5 ? "a" : "b")) };
  const started = performance.now();
  check(data);
  assert.ok(performance.now() - started < 15000, `${performance.now() - started} ms`);
});
