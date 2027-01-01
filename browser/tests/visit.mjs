// Visits the finished site as a person would, in a real browser:
//   node browser/tests/visit.mjs build/site
//   node browser/tests/visit.mjs https://colile1.github.io/pipeline-lab/
//   node browser/tests/visit.mjs build/site firefox
// Needs: npm install --no-save playwright axe-core && npx playwright install chromium
// The steps are exported, so another Playwright-style page can run them too.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const PAGES = ["index", "check", "summary", "findings", "explorer", "dashboard", "guide", "about", "privacy", "releases", "licences"];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".wasm": "application/wasm", ".png": "image/png", ".csv": "text/csv" };
const WORKBOOK = fileURLToPath(new URL("fixtures/survey.xlsx", import.meta.url));

/** Serve a built site. Output: {base, close}. */
export function serve(folder) {
  const server = http.createServer((request, response) => {
    const file = path.join(folder, decodeURIComponent(new URL(request.url, "http://x").pathname).replace(/\/$/, "/index.html"));
    if (!file.startsWith(path.resolve(folder)) || !fs.existsSync(file)) { response.writeHead(404).end(); return; }
    response.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(response);
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () =>
    resolve({ base: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() })));
}

/**
 * Go through the whole site. Throws at the first thing a visitor would call broken.
 * axe: the source of axe-core, which looks for accessibility faults; without it that part is skipped.
 */
export async function visit(page, base, say = console.log, axe = "") {
  const trouble = [];
  page.on("console", (m) => m.type() === "error" && trouble.push(`console: ${m.text()}`));
  page.on("pageerror", (e) => trouble.push(`page error: ${e}`));
  page.on("response", (r) => r.status() >= 400 && trouble.push(`HTTP ${r.status()}: ${r.url()}`));
  page.on("request", (r) => !r.url().startsWith(base) && !/^(blob|data):/.test(r.url()) && trouble.push(`other site: ${r.url()}`));
  const calm = (where) => assert.deepEqual(trouble, [], where);
  const fits = async (where) => {
    const extra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(extra <= 0, `${where} scrolls sideways by ${extra} px`);
  };
  const usable = async (where) => {
    if (!axe) return;
    // Opened, so that what is folded away is looked at too. The scroll areas settle a moment later.
    await page.evaluate(() => document.querySelectorAll("details").forEach((d) => { d.open = true; }));
    await page.waitForTimeout(400);
    await page.evaluate(`${axe};0`);
    const faults = await page.evaluate(async (tags) => (await window.axe.run(document, { runOnly: tags })).violations
      .map((v) => `${v.id}, ${v.nodes.length} times, such as ${v.nodes[0].html.slice(0, 200)}`),
    ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]);
    assert.deepEqual(faults, [], `${where} has accessibility faults`);
  };
  const card = (title) => page.locator(".card", { has: page.getByRole("heading", { name: title, exact: true }) });
  const download = async (within, name) => {
    const [file] = await Promise.all([page.waitForEvent("download"), within.getByRole("button", { name }).click()]);
    return fs.readFileSync(await file.path(), "utf8");
  };

  for (const name of PAGES) {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${base}${name}.html`, { waitUntil: "networkidle" });
    assert.equal(await page.locator(".banner-error").count(), 0, `${name} shows an error`);
    await fits(name);
    await page.setViewportSize({ width: 375, height: 800 });
    await fits(`${name} on a phone`);
    await usable(`${name} on a phone`);
    calm(name);
  }
  say(`every page opens, on a desktop and a phone${axe ? ", and no accessibility fault is found" : ""}`);

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${base}summary.html`);
  const first = page.locator(".sort-button").first();
  await first.focus();
  await page.keyboard.press("Enter");
  assert.equal(await page.locator("th[aria-sort=ascending]").count(), 1, "a table can be sorted from the keyboard");

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${base}check.html`);
  const rows = Array.from({ length: 120 }, (_, i) => [i % 2 ? "treated" : "home", `${1 + i % 28}/0${1 + i % 9}/2026`, `P${i % 31}`, (i * 37 % 101) / 10, i % 2 ? "yes" : "no"]);
  await page.locator("#csv-file").setInputFiles({ name: "planted.csv", mimeType: "text/csv",
    buffer: Buffer.from([["outcome", "day", "patient", "size", "answer"], ...rows].map((r) => r.join(",")).join("\n")) });
  await page.getByRole("button", { name: 'Leave out "outcome"' }).click();
  assert.doesNotMatch(await page.locator("#health").innerText(), /gives the answer away/);
  await page.getByText("Summary of every column").click();
  await page.getByRole("button", { name: "Test in date order" }).click();
  assert.match(await page.locator("#order-note").innerText(), /date order, by "day"/);
  await page.getByRole("button", { name: 'Keep each "patient" together' }).click();
  assert.match(await page.locator("#order-note").innerText(), /same "patient" will be kept together: 31 groups/);
  await page.locator("#group-by").selectOption("");
  assert.equal(await page.locator("#order-note").innerText(), "");
  // The browser reports the opening a moment later, so wait for the table itself.
  await page.locator("#summary-table table").first().waitFor();
  assert.match(await page.locator("#summary-table").innerText(), /size[\s\S]*answer/);
  say("the data check finds a planted problem and removes it when asked, and offers date order and groups");

  await page.locator("#csv-file").setInputFiles(WORKBOOK);
  await page.getByText("survey.xlsx: 60 rows and 7 columns.").waitFor();
  assert.equal(await page.locator("#sheet").inputValue(), "Data & more");
  for (const model of ["logreg", "random_forest"]) await page.locator(`input[name=model][value=${model}]`).uncheck();
  await page.locator("#start").click();
  await page.locator("#results .verdict, #test-banner .banner").first().waitFor({ timeout: 400000 });
  assert.equal(await page.locator("#test-banner").innerText(), "");
  say(`a test on an Excel file finishes: ${await page.locator("#results .verdict").first().innerText()}`);

  // Sixty rows is too few to set any aside, and the page has to say so.
  assert.match(await card("Which columns matter").innerText(), /too few to set any aside/);
  assert.match(await download(card("The code"), "Download script"), /read_excel\('survey\.xlsx'/);
  assert.match(await download(card("Write it up"), "Download report"), /Draft methods text/);
  await page.locator("#new-rows").setInputFiles(WORKBOOK);
  const predict = card("Predict new rows");
  await predict.getByText("Predicted 60 rows").waitFor({ timeout: 60000 });
  const saved = await download(predict, "Download with predictions");
  await page.setViewportSize({ width: 375, height: 800 });
  await fits("results on a phone");
  await usable("results on a phone");
  assert.equal(saved.trim().split("\r\n").length, 61);
  assert.match(saved, /predicted_answer/);
  say("the script, the report and the predictions download");

  await page.getByRole("button", { name: "Keep this result" }).click();
  await page.reload();
  const kept = page.locator("#kept-card");
  assert.match(await kept.innerText(), /survey\.xlsx, predicting "answer"/);
  await page.setViewportSize({ width: 375, height: 800 });
  await fits("kept results on a phone");
  await page.setViewportSize({ width: 1280, height: 900 });
  const hidden = await kept.locator(".table-scroll").evaluate((el) => el.scrollWidth - el.clientWidth);
  assert.ok(hidden <= 0, `the kept table hides its last ${hidden} px on a desktop`);
  const carried = await download(kept, "Save to a file");
  await kept.getByRole("button", { name: "Remove all" }).click();
  assert.match(await kept.innerText(), /Nothing is kept in this browser yet/);
  const open = (name, text) => page.locator("#kept-file").setInputFiles({ name, mimeType: "application/json", buffer: Buffer.from(text) });
  await open("other.json", "{}");
  await kept.getByText("This is not a file of kept results").waitFor();
  await open("kept.json", carried);
  await kept.getByText("1 result added.").waitFor();
  await open("kept.json", carried);
  await kept.getByText("1 result was already here.").waitFor();
  assert.equal(await kept.locator("tbody tr").count(), 1);
  await kept.getByRole("button", { name: "Remove all" }).click();
  assert.equal(await kept.locator("tbody tr").count(), 0);
  say("a result can be kept, survives a reload, moves as a file and can be removed");

  calm("check.html");

  await page.evaluate(() => { setTimeout(() => { throw new Error("planted fault"); }, 0); });
  await page.locator("#fault", { hasText: "planted fault" }).waitFor();
  assert.match(await page.locator("#fault a").getAttribute("href"), /issues\/new/);
  assert.deepEqual(trouble.splice(0).filter((t) => !t.includes("planted fault")), []);
  say("a fault in the page is explained");

  // GitHub only shows the page for wrong addresses on the real site.
  if (new URL(base).hostname.endsWith(".github.io")) {
    const answer = await page.goto(`${base}no-such-page/at-all`, { waitUntil: "networkidle" });
    assert.equal(answer.status(), 404);
    await page.getByRole("heading", { name: "There is no page at this address" }).waitFor();
    assert.equal(trouble.filter((t) => !t.includes("404")).length, 0, trouble.join("\n"));
    say("a wrong address gets a helpful page");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const where = process.argv[2] || "build/site";
  const name = process.argv[3] || "chromium";
  const browsers = await import("playwright");
  const axe = fs.readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
  const site = /^https?:/.test(where) ? { base: where, close() {} } : await serve(path.resolve(where));
  const browser = await browsers[name].launch();
  const page = await browser.newPage();
  try {
    await visit(page, site.base, (line) => console.log(`${name}: ${line}`), axe);
  } catch (err) {
    await page.screenshot({ path: "visit-failed.png", fullPage: true }).catch(() => {});
    console.error(err);
    process.exitCode = 1;
  } finally {
    await browser.close();
    site.close();
  }
}
