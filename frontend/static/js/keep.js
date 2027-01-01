// keep.js - keep finished tests in this browser and compare them.
//
// Nothing is kept unless the visitor presses the button. What is kept is
// file and column names and scores, never rows, and it stays in this browser. The
// first half has no page access, so browser/tests can run it directly.

const KEPT_KEY = "pipeline-lab-kept-1";
const MOST_KEPT = 50;

/**
 * What to remember about one test.
 * Inputs: result - from the advisor; context - {filename, target, columns:
 * [name used], leftOut: [name], orderedBy, groupedBy, model, steps: [name], now: Date}.
 */
function keptEntry(result, context) {
  const best = result.models.find((m) => m.model === result.best_model);
  const { holdout } = result;
  return {
    kept: context.now.toISOString(), file: context.filename, target: context.target, rows: result.rows_used,
    columns: context.columns, leftOut: context.leftOut, orderedBy: context.orderedBy || null,
    groupedBy: context.groupedBy || null,
    model: context.model, steps: context.steps, metric: result.metric, higher: result.higher_is_better,
    score: holdout ? holdout.recommended : best.final.mean, guess: holdout ? holdout.guess : result.guess, evidence: result.evidence,
    unseen: holdout ? holdout.rows : 0,
  };
}

const isEntry = (e) => Boolean(e) && ["kept", "file", "target", "model", "metric"].every((k) => typeof e[k] === "string")
  && ["score", "guess", "rows", "unseen"].every((k) => Number.isFinite(e[k])) && [e.steps, e.columns, e.leftOut].every(Array.isArray);

/** Kept results, oldest first. Anything unreadable counts as nothing kept. */
function readKept(storage) {
  try {
    const list = JSON.parse(storage.getItem(KEPT_KEY));
    return Array.isArray(list) ? list.filter(isEntry) : [];
  } catch {
    return [];
  }
}

/** Save the list, the newest MOST_KEPT of it. Raises: an Error to show. */
function writeKept(storage, entries) {
  try {
    if (entries.length) storage.setItem(KEPT_KEY, JSON.stringify(entries.slice(-MOST_KEPT)));
    else storage.removeItem(KEPT_KEY);
  } catch {
    throw new Error("This browser does not allow the page to keep anything. Private windows often block it. "
      + "Download the report instead.");
  }
}

/** Groups that can fairly sit in one table: same file, same answer, same score. */
function keptGroups(entries) {
  const groups = new Map();
  entries.forEach((entry) => {
    const key = JSON.stringify([entry.file, entry.target, entry.metric]);
    groups.set(key, [...(groups.get(key) || []), entry]);
  });
  return [...groups.values()];
}

const NOTES = { weak: " (could be luck)", none: " (not better than guessing)" };

function keptRow(entry) {
  const digits = entry.metric === "rmse" ? 4 : 3;
  return {
    Remove: "", // first, so that a wide table cannot push it out of sight
    Kept: new Date(entry.kept).toLocaleString("en-ZA", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }),
    "Best model": [entry.model, ...entry.steps].join(", ") + (NOTES[entry.evidence] || ""),
    "Left out": entry.leftOut.join(", ") || "none",
    Rows: entry.unseen ? `${entry.rows}, ${entry.unseen} unseen` : entry.rows, Order: entry.orderedBy ? `by ${entry.orderedBy}` : entry.groupedBy ? `${entry.groupedBy} together` : "mixed",
    [entry.metric === "rmse" ? "RMSE" : "Macro-F1"]: fmt(entry.score, digits),
    Guessing: fmt(entry.guess, digits),
  };
}

// ------------------------------------------------------------------ page

/** The browser's storage, or a stand-in that refuses when it is blocked. */
function browserStorage() {
  try {
    return window.localStorage;
  } catch {
    return { getItem: () => null, setItem() { throw new Error("blocked"); }, removeItem() {} };
  }
}

/** Draw the kept results, or hide the card when there are none. */
function drawKept() {
  const holder = document.getElementById("kept");
  const entries = readKept(browserStorage());
  clearChildren(holder);
  document.getElementById("kept-card").hidden = !entries.length;
  const change = (next) => {
    writeKept(browserStorage(), next);
    drawKept();
    document.getElementById("kept-title").focus(); // the button is gone, so give the keyboard a place to be
  };
  keptGroups(entries).forEach((group) => {
    holder.appendChild(heading(`${group[0].file}, predicting "${group[0].target}". ${group[0].higher ? "Higher" : "Lower"} is better.`, 3, "check-title"));
    const table = buildTable(group.map((entry) => keptRow(entry)));
    table.querySelectorAll("tbody tr").forEach((tr, i) => {
      const remove = button("Remove", () => change(entries.filter((e) => e !== group[i])));
      remove.setAttribute("aria-label", `Remove the result kept ${tr.children[1].textContent}`);
      clearChildren(tr.firstElementChild);
      tr.firstElementChild.appendChild(remove);
    });
    const wrap = document.createElement("div");
    wrap.className = "table-scroll";
    wrap.appendChild(table);
    holder.appendChild(wrap);
  });
  if (!entries.length) return;
  const row = document.createElement("p");
  row.className = "button-row";
  row.appendChild(button("Download as CSV", () => downloadCsv(entries.map((e) =>
    ({ ...e, columns: e.columns.join("; "), leftOut: e.leftOut.join("; "), steps: e.steps.join("; ") })), "kept-results.csv")));
  row.appendChild(button("Remove all", () => change([])));
  holder.appendChild(row);
}

/** The button that keeps one result. entry is made when it is pressed. */
function keepButton(entry) {
  const row = document.createElement("div");
  const line = document.createElement("p");
  line.className = "button-row";
  const said = document.createElement("div");
  said.setAttribute("role", "status");
  const keep = button("Keep this result", () => {
    try {
      writeKept(browserStorage(), [...readKept(browserStorage()), entry()]);
      keep.disabled = true;
      drawKept();
      showBanner(said, "Kept in this browser. It is listed under \"Results you kept\" at the end of this page.", "info");
    } catch (err) {
      showBanner(said, err.message);
    }
  });
  line.appendChild(keep);
  row.append(line, said);
  return row;
}
