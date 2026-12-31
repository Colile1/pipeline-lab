// Run with: node --test browser/tests/*.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { load, plain } from "./load.mjs";

const js = load("csv.js", "predict.js");
const first = js.parseCsv("size;code;town;price\n1,5;1;Vaal;10\n2;2;Klerksdorp;20\n");
const features = [{ name: "size", kind: "number" }, { name: "code", kind: "category" }, { name: "town", kind: "category" }];
const read = (text) => js.readNewRows((options) => js.parseCsv(text, options), first, features, "price");

test("a second file is read like the first, whatever its order and extra columns", async () => {
  const { columns } = plain(await read("town;extra;code;size\n007;x;1;3\nVaal;y;2;4,5\n"));
  assert.deepEqual(columns, [
    { name: "size", kind: "number", values: [3, 4.5] },
    { name: "code", kind: "category", values: [1, 2] },
    { name: "town", kind: "category", values: ["007", "Vaal"] }, // text stays text, zeros included
  ]);
});

test("an old answer in the new file is ignored, even an unreadable one", async () => {
  assert.equal((await read("size;code;town;price\n1;1;Vaal;unknown\n")).columns.length, 3);
});

test("a file that does not fit is refused with the reason", async () => {
  await assert.rejects(() => read("size;code\n1;1\n"), { message: /no column called "town"/ });
  await assert.rejects(() => read("size;code;town\n1;1;Vaal\nbig;1;Vaal\n"), { message: /data row 2 here has "big"/ });
  await assert.rejects(() => read(`size;code;town\n${"1;1;Vaal\n".repeat(20001)}`), { message: /The most this page can predict/ });
});

test("the download keeps the visitor's own cells and adds one column", async () => {
  const { file } = await read('size;code;town;note\n1,50;1;Vaal;"a;b ""c"""\n2;1;Vaal;\n');
  assert.equal(js.withPredictions(file, [10.25, 11], "price"),
    '\uFEFFsize;code;town;note;predicted_price\r\n1,50;1;Vaal;"a;b ""c""";10,25\r\n2;1;Vaal;;11\r\n');
  assert.equal(js.predictionName(["predicted_price"], "price"), "predicted_price_new");
});

test("unfamiliar values are described, and silence means there were none", () => {
  assert.equal(js.unfamiliarText({ rows: 0, columns: [] }, 5), "");
  assert.match(js.unfamiliarText({ rows: 2, columns: [{ name: "town", kind: "category", rows: 2 }] }, 5), /2 of the 5 rows.*"town" has a value not seen/);
});
