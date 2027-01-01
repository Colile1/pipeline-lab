// carry.js - take kept results to another device as a file.
//
// This is instead of accounts: the visitor carries the file, and the site
// stores nothing. A file can come from anyone, so everything in it is checked
// before it is used. No page access here, so browser/tests can run it directly.

const KEPT_FORMAT = "pipeline-lab-kept-results";
const MAX_KEPT_BYTES = 1024 * 1024;

/** The text of a file holding the kept results. */
function keptFile(entries, now) {
  return JSON.stringify({ format: KEPT_FORMAT, version: 1, saved: now.toISOString(), results: entries }, null, 1);
}

/**
 * Read such a file.
 * Output: {entries, unreadable}, where unreadable counts results left out
 * because something in them was missing or wrong.
 * Raises: an Error worded for the person who chose the file.
 */
function openKept(text) {
  let data = null;
  try {
    data = JSON.parse(text);
  } catch { /* said below */ }
  if (data && Array.isArray(data.models)) {
    throw new Error("This is the full record of one test, from \"Download all results\". Choose a file made with \"Save to a file\".");
  }
  if (!data || data.format !== KEPT_FORMAT || !Array.isArray(data.results)) {
    throw new Error("This is not a file of kept results. Choose one made with \"Save to a file\" on this page.");
  }
  if (data.version !== 1) {
    throw new Error("This file was made by a newer version of this page. Reload the page and try again.");
  }
  const entries = data.results.map(cleanEntry).filter(Boolean);
  if (data.results.length && !entries.length) throw new Error("None of the results in this file could be read.");
  return { entries, unreadable: data.results.length - entries.length };
}

/**
 * Add opened results to those already kept, by date and without doubles.
 * Output: {entries, added, already, dropped}; dropped counts the oldest ones
 * that no longer fit.
 */
function mergeKept(mine, opened) {
  const seen = new Set(mine.map((e) => JSON.stringify(e)));
  const fresh = opened.filter((e) => {
    const key = JSON.stringify(e);
    return !seen.has(key) && seen.add(key);
  });
  const all = [...mine, ...fresh].sort((a, b) => Date.parse(a.kept) - Date.parse(b.kept));
  return { entries: all.slice(-MOST_KEPT), added: fresh.length, already: opened.length - fresh.length,
    dropped: Math.max(0, all.length - MOST_KEPT) };
}

/** What happened, in words. */
function mergedText({ added, already, dropped }, unreadable) {
  const results = (n) => `${n} ${n === 1 ? "result" : "results"}`;
  return [added || !already ? `${results(added)} added.` : "",
    already ? `${results(already)} ${already === 1 ? "was" : "were"} already here.` : "",
    unreadable ? `${results(unreadable)} could not be read and ${unreadable === 1 ? "was" : "were"} left out.` : "",
    dropped ? `This page keeps ${MOST_KEPT}, so the oldest ${dropped === 1 ? "one was" : `${dropped} were`} removed.` : ""].filter(Boolean).join(" ");
}

/** Text that a spreadsheet will show and not run, even from someone else's file. */
function plainCell(value) {
  return typeof value === "string" && /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

// ------------------------------------------------------------------ page

/** Open a chosen file and add its results to this browser. */
async function useKeptFile(file) {
  const banner = document.getElementById("kept-banner");
  clearChildren(banner);
  if (!file) return;
  try {
    if (file.size > MAX_KEPT_BYTES) throw new Error("This file is too large to be kept results. If it is your data, choose it in step 1.");
    const { entries, unreadable } = openKept(await file.text());
    const merged = mergeKept(readKept(browserStorage()), entries);
    writeKept(browserStorage(), merged.entries);
    drawKept();
    showBanner(banner, mergedText(merged, unreadable), "info");
  } catch (err) {
    showBanner(banner, err.message);
  }
}
