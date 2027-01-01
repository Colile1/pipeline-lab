// check.js - the "Check your data" page: read a file, show what the record
// suggests, then test the choices on the visitor's own rows.
//
// Reading and describing the file is csv.js. Finding problems in it is
// health.js. Scoring happens in
// check-worker.js, which runs the research engine; this file only asks,
// shows and explains.

const MODEL_NAMES = {
  logreg: "Logistic regression", svm: "Support vector machine",
  random_forest: "Random forest", gradient_boosting: "Gradient boosting",
};
const OPTION_NAMES = {
  "scaling:standard": "standard scaling", "scaling:minmax": "min-max scaling",
  "scaling:robust": "robust scaling",
  "imputation:median": "fill gaps with the median",
  "imputation:knn": "fill gaps from similar rows (kNN)",
  "encoding:ordinal": "number the categories (ordinal)", "encoding:target": "target encoding",
  "selection:chi2": "keep half the columns (chi-square)",
  "selection:mutual_info": "keep half the columns (mutual information)",
  "selection:rfe": "keep half the columns (recursive elimination)",
  "selection:lasso": "keep columns chosen by lasso",
};
const CHOICE_NAMES = {
  scaling: "Scaling", imputation: "Filling gaps", encoding: "Encoding categories",
  selection: "Dropping columns",
};
const MISSING_RATES = [0.05, 0.15, 0.3];
const MAX_FILE_BYTES = 20 * 1024 * 1024;
// Above this, a score is more often a leaked answer than a good model.
const TOO_GOOD = 0.99;

const state = { file: null, uses: {}, findings: [], answer: null, repeats: [], dropRepeats: false, orderedBy: null, groupedBy: null, worker: null, startedAt: 0 };
const CARDS = ["columns-card", "health-card", "evidence-card", "test-card"];
const byId = (id) => document.getElementById(id);
const optionName = (choice, option) => OPTION_NAMES[`${choice}:${option}`] || option;

function modelName(model, task) {
  return model === "logreg" && task === "regression" ? "Linear regression" : MODEL_NAMES[model];
}

function button(text, onClick, className = "btn-secondary") {
  const node = document.createElement("button");
  node.type = "button";
  node.className = className;
  node.textContent = text;
  node.addEventListener("click", onClick);
  return node;
}

function scrollingTable(rows) {
  const wrap = document.createElement("div");
  wrap.className = "table-scroll";
  wrap.appendChild(buildTable(rows));
  return wrap;
}

function card(title) {
  const node = document.createElement("div");
  node.className = "card";
  const h = heading(title, 2, "card-title");
  node.appendChild(h);
  return node;
}

// ------------------------------------------------------------ step 1: file

function hideFile() {
  stopTest();
  state.file = null;
  clearChildren(byId("file-banner"));
  [...CARDS, "results"].forEach((id) => { byId(id).hidden = true; });
}

function useTable(table, filename, target = null) {
  hideFile();
  state.file = { ...table, filename };
  const { columns, rows } = state.file;
  state.uses = {};
  state.repeats = repeatedRows(columns);
  state.dropRepeats = false;
  state.orderedBy = null;
  state.groupedBy = null;
  columns.forEach((c) => { state.uses[c.name] = describeColumn(c).ignore ? "ignore" : c.kind; });
  showBanner(byId("file-banner"),
    `${filename}: ${rows.toLocaleString("en-ZA")} rows and ${columns.length} columns.`, "info");

  const select = byId("target");
  clearChildren(select);
  columns.forEach((c) => select.add(new Option(c.name, c.name)));
  // The answer is usually the last column; the visitor can change it.
  select.value = target || columns[columns.length - 1].name;
  CARDS.forEach((id) => { byId(id).hidden = false; });
  targetChanged();
}

/**
 * Open a chosen file, CSV or Excel.
 * Output: {sheets, parse}; sheets is [] for a CSV, and parse(options, sheet)
 * resolves with the parsed table. Raises: an Error to show.
 */
async function openFile(file) {
  if (file.size > MAX_FILE_BYTES) {
    throw new Error(`${file.name} is larger than 20 MB. Save a sample of the rows and try that.`);
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (isLockedOrOldExcel(bytes)) {
    throw new Error("This is an older .xls file or has a password. In Excel, save it as an Excel Workbook (.xlsx) "
      + "without a password, then choose it again.");
  }
  if (isExcel(bytes)) {
    const book = await openWorkbook(bytes);
    return {
      sheets: book.sheets,
      parse: async (options, sheet = book.sheets[0]) => parseSheet(await book.read(sheet), sheet, options),
    };
  }
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder("windows-1252").decode(bytes); // older Excel exports
  }
  return { sheets: [], parse: async (options) => parseCsv(text, options) };
}

async function useFile(file) {
  if (!file) return;
  hideFile();
  try {
    const { sheets, parse } = await openFile(file);
    const select = byId("sheet");
    clearChildren(select);
    sheets.forEach((name) => select.add(new Option(name, name)));
    byId("sheet-row").hidden = sheets.length < 2;
    // Many workbooks open with a page of notes; start on the first real table.
    for (const name of sheets.length > 1 ? sheets : []) {
      try {
        await parse({}, name);
        select.value = name;
        break;
      } catch { /* not a table; the visitor can still choose it and see why */ }
    }
    const show = async () => {
      hideFile();
      try {
        useTable(await parse({}, select.value || undefined), file.name);
      } catch (err) {
        showBanner(byId("file-banner"), err.message);
      }
    };
    select.onchange = show;
    await show();
  } catch (err) {
    byId("sheet-row").hidden = true;
    showBanner(byId("file-banner"), err.message);
  }
}

async function useExample(name, target) {
  byId("csv-file").value = "";
  byId("sheet-row").hidden = true;
  try {
    const response = await fetch(`examples/${name}.csv`);
    if (!response.ok) throw new Error(`The example could not be loaded (HTTP ${response.status}).`);
    useTable(parseCsv(await response.text()), `${name}.csv`, target);
  } catch (err) {
    showBanner(byId("file-banner"), err.message);
  }
}

// --------------------------------------------------------- step 2: columns

function targetChanged() {
  const target = state.file.columns.find((c) => c.name === byId("target").value);
  if (state.orderedBy === target.name) state.orderedBy = null;
  if (state.groupedBy === target.name) state.groupedBy = null;
  byId("task").value = inferTask(target);
  byId("task").options[1].disabled = target.kind !== "number";
  describe();
}

/**
 * The chosen columns, without rows that have no answer or were left out as
 * copies. In date order the rows come oldest first, and byDate says how.
 * byGroup says which rows are to be kept together.
 */
function currentChoice() {
  const target = state.file.columns.find((c) => c.name === byId("target").value);
  const keep = target.values.map((v, i) => v !== null && !(state.dropRepeats && state.repeats[i]));
  const dates = state.orderedBy && readDates(state.file.columns.find((c) => c.name === state.orderedBy).values);
  const holder = state.groupedBy && state.file.columns.find((c) => c.name === state.groupedBy);
  const rows = (dates ? dateOrder(dates.times) : keep.map((_, i) => i))
    .filter((i) => keep[i] && !(holder && holder.values[i] === null));
  const only = (values) => rows.map((i) => values[i]);
  const features = state.file.columns
    .filter((c) => c !== target && state.uses[c.name] !== "ignore")
    .map((c) => ({ name: c.name, kind: state.uses[c.name], values: only(c.values) }));
  return {
    task: byId("task").value, features,
    target: { name: target.name, values: only(target.values) },
    unanswered: target.values.filter((v) => v === null).length,
    byGroup: holder && { column: holder.name, values: only(holder.values), isText: holder.kind !== "number",
      groups: new Set(only(holder.values)).size, ungrouped: keep.filter((k, i) => k && holder.values[i] === null).length },
    byDate: dates && { column: state.orderedBy, dayFirst: dates.order === "day first",
      undated: keep.filter((k, i) => k && dates.times[i] === null).length,
      span: rows.length ? dateSpan(rows.map((i) => dates.times[i])) : ["-", "-"] },
  };
}

function describe() {
  stopTest();
  byId("results").hidden = true;
  const choice = currentChoice();
  const facts = profile(choice.features, choice.target);
  const tiles = byId("profile");
  clearChildren(tiles);
  [
    ["Rows with an answer", facts.rows.toLocaleString("en-ZA")],
    ["Number columns", facts.numeric],
    ["Category columns", facts.categorical],
    ["Cells missing", `${(100 * facts.missingShare).toFixed(1)}%`],
  ].forEach(([label, value]) => tiles.appendChild(statTile(label, value)));

  const notes = [];
  if (choice.unanswered) {
    notes.push(`${choice.unanswered} rows have nothing in "${choice.target.name}" and will be left out.`);
  }
  if (choice.byDate && choice.byDate.undated) {
    notes.push(`${several(choice.byDate.undated, "row has", "rows have")} no date that can be read in "${choice.byDate.column}" and will be left out.`);
  }
  if (choice.byGroup && choice.byGroup.ungrouped) {
    notes.push(`${several(choice.byGroup.ungrouped, "row has", "rows have")} nothing in "${choice.byGroup.column}" and will be left out.`);
  }
  state.file.columns.forEach((c) => {
    const { ignore } = describeColumn(c);
    if (ignore && c.name !== choice.target.name && state.uses[c.name] === "ignore") {
      notes.push(`"${c.name}" is ignored because ${ignore}.`);
    }
  });
  if (facts.scaleRatio >= 100) {
    notes.push(`One number column varies ${Math.round(facts.scaleRatio).toLocaleString("en-ZA")} times more `
      + "than the typical one. Models that compare sizes can be misled by that, so watch the scaling result.");
  }
  const holder = byId("column-notes");
  clearChildren(holder);
  if (notes.length) holder.appendChild(bulletList(notes));
  drawColumns(choice.target.name);
  drawSummary();
  byId("linear-name").textContent = modelName("logreg", choice.task);
  byId("order-note").textContent = choice.byDate
    ? `Rows will be tested in date order, by "${choice.byDate.column}": learn from earlier rows, test on later ones.`
    : choice.byGroup ? `Rows with the same "${choice.byGroup.column}" will be kept together: ${choice.byGroup.groups.toLocaleString("en-ZA")} groups. `
      + "The model is tested only on ones it has not met." : "";
  drawGroupChoice(choice.target.name);
  drawHealth(choice);
  drawEvidence(choice, facts);
}

/** Follow a column of dates, or stop. It gives the order; as a category it would only be noise. */
function orderBy(name) {
  state.orderedBy = name;
  if (!name) return;
  groupBy(null);
  state.uses[name] = "ignore";
}

/** Keep rows with the same value in a column together, or stop. For a new group the value means nothing. */
function groupBy(name) {
  if (state.groupedBy) {
    const before = state.file.columns.find((c) => c.name === state.groupedBy);
    state.uses[before.name] = describeColumn(before).ignore ? "ignore" : before.kind;
  }
  state.groupedBy = name;
  if (!name) return;
  state.orderedBy = null;
  state.uses[name] = "ignore";
}

/** The list of columns that rows can be kept together by. */
function drawGroupChoice(targetName) {
  const options = groupColumns(state.file.columns, targetName);
  const select = byId("group-by");
  byId("group-row").hidden = !options.length;
  clearChildren(select);
  select.add(new Option("no, every row stands alone", ""));
  options.forEach((c) => select.add(new Option(`rows with the same "${c.name}"`, c.name)));
  select.value = state.groupedBy || "";
}

/** Summary tables of the columns in use, the one to predict last. */
function summaryOf(choice) {
  const target = { ...choice.target, kind: choice.task === "regression" ? "number" : "category" };
  return summaryRows(describeData([...choice.features, target]));
}

function drawSummary() {
  const holder = byId("summary-table");
  clearChildren(holder);
  if (!state.file || !byId("summary-detail").open) return; // worked out only when someone looks
  const [numbers, categories] = summaryOf(currentChoice());
  holder.appendChild(paragraph("The columns in use, over the rows that have an answer. This is often the first table in a "
    + "write-up, and it is in the report too."));
  [["Numbers", numbers, "summary-numbers.csv"], ["Categories", categories, "summary-categories.csv"]].forEach(([title, rows, name]) => {
    if (!rows.length) return;
    holder.appendChild(heading(title, 3, "check-title"));
    holder.appendChild(scrollingTable(rows));
    const line = document.createElement("p");
    line.className = "button-row";
    line.appendChild(button(`Download ${title.toLowerCase()} as CSV`, () => downloadCsv(rows, name)));
    holder.appendChild(line);
  });
}

// ------------------------------------------------------ step 3: data check

function drawHealth(choice) {
  const holder = byId("health");
  clearChildren(holder);
  const findings = inspect(state.file, {
    uses: state.uses, targetName: choice.target.name, task: choice.task,
    dropRepeats: state.dropRepeats, repeats: state.repeats, orderedBy: state.orderedBy, groupedBy: state.groupedBy,
  });
  state.findings = findings;
  const fixes = findings.filter((f) => f.level === "fix").length;
  const looks = findings.length - fixes;
  const looksText = `${looks} ${looks === 1 ? "thing is" : "things are"} worth a look`;
  const [text, kind] = fixes
    ? [`${fixes} ${fixes === 1 ? "problem" : "problems"} to sort out before you trust a score`
      + `${looks ? `, and ${looksText}` : ""}.`, "unclear"]
    : looks ? [`Nothing serious was found. ${looksText[0].toUpperCase()}${looksText.slice(1)}.`, "null"]
      : ["No common problems were found.", "positive"];
  holder.appendChild(paragraph(text, `verdict ${kind}`));
  if (findings.length) {
    const list = document.createElement("ul");
    list.className = "check-list";
    findings.forEach((finding) => list.appendChild(findingItem(finding)));
    holder.appendChild(list);
  }
  holder.appendChild(explainer("What was checked, and what was not", [
    "Columns that give the answer away, repeated rows, rows that contradict each other, very small groups, "
    + "too few rows, mostly empty columns, twin columns, numbers stored as text, codes such as 999 for a "
    + "missing value, mixed spellings, dates, and rows that seem to belong together.",
    "Only a column that gives away nearly the whole answer is reported. One that gives away part of it can "
    + "slip through, so ask of every column: would I know this before I know the answer?",
    "This finds problems that show in the file itself. It cannot tell whether the data was collected fairly, "
    + "whether it is correct, or whether you are allowed to use it.",
  ]));
}

function findingItem(finding) {
  const item = document.createElement("li");
  const label = document.createElement("span");
  label.className = finding.level === "fix" ? "status-failed" : "status-unknown";
  label.textContent = finding.level === "fix" ? "Fix first" : "Worth a look";
  const body = document.createElement("div");
  body.appendChild(heading(finding.title, 3, "check-title"));
  body.appendChild(paragraph(finding.why, "card-body"));
  const act = (text, change) => body.appendChild(button(text, () => {
    change();
    describe();
    byId("step-health").focus(); // the button is gone, so give the keyboard a place to be
  }));
  if (finding.action === "ignore") {
    act(`Leave out "${finding.column}"`, () => { state.uses[finding.column] = "ignore"; });
  } else if (finding.action === "dedupe") {
    act(state.dropRepeats ? "Put the copies back" : "Leave the copies out",
      () => { state.dropRepeats = !state.dropRepeats; });
  } else if (finding.action === "order") {
    const on = state.orderedBy === finding.column;
    act(on ? "Mix the rows at random instead" : "Test in date order", () => {
      orderBy(on ? null : finding.column);
    });
  } else if (finding.action === "group") {
    const on = state.groupedBy === finding.column;
    act(on ? "Mix the rows at random instead" : `Keep each "${finding.column}" together`, () => groupBy(on ? null : finding.column));
  }
  item.append(label, body);
  return item;
}

function drawColumns(targetName) {
  const holder = byId("columns-table");
  const rows = state.file.columns.filter((c) => c.name !== targetName);
  clearChildren(holder);
  if (!rows.length) return;
  const table = buildTable(rows.map((c) => {
    const { distinct, missing } = describeColumn(c);
    return { Column: c.name, "Different values": distinct, Missing: missing, "Use as": "" };
  }));
  table.querySelectorAll("tbody tr").forEach((tr, i) => {
    const column = rows[i];
    const select = document.createElement("select");
    select.setAttribute("aria-label", `Use ${column.name} as`);
    if (column.kind === "number") select.add(new Option("number", "number"));
    select.add(new Option("category", "category"));
    select.add(new Option("ignore", "ignore"));
    select.value = state.uses[column.name];
    select.addEventListener("change", () => {
      state.uses[column.name] = select.value;
      describe();
      // The table was redrawn; put the reader back where they were.
      byId("columns-table").querySelectorAll("select")[i].focus();
    });
    clearChildren(tr.lastElementChild);
    tr.lastElementChild.appendChild(select);
  });
  holder.appendChild(table);
}

// -------------------------------------------------------- step 4: evidence

async function drawEvidence(choice, facts) {
  const holder = byId("evidence");
  clearChildren(holder);
  if (!choice.features.length) {
    holder.appendChild(paragraph("Every column is set to ignore.", "muted"));
    return;
  }
  let record;
  try {
    record = await loadSaved("evidence");
  } catch (err) {
    showBanner(holder, err.message);
    return;
  }
  const similar = similarDatasets(record.datasets, facts, choice.task);
  const missingRate = MISSING_RATES.reduce((best, rate) =>
    (Math.abs(rate - facts.missingShare) < Math.abs(best - facts.missingShare) ? rate : best));
  const relevant = [
    facts.numeric && "scaling", facts.numericMissing && "imputation", facts.categorical && "encoding",
  ].filter(Boolean);
  const unit = choice.task === "regression" ? "% less error" : " points of macro-F1";

  const rows = relevant.flatMap((name) => Object.keys(MODEL_NAMES).map((model) => {
    const [best] = summariseEffects(record.effects,
      { choice: name, model, task: choice.task, missingRate, similar });
    if (!best) return null;
    return {
      Choice: CHOICE_NAMES[name], Model: modelName(model, choice.task),
      "Best option on record": best.typical > 0 ? optionName(name, best.option) : "none beat plain",
      "Typical gain": best.typical > 0 ? `${best.typical.toFixed(2)}${unit}` : "0",
      "Helped on": `${best.helped} of ${best.total}`,
      "Like yours": best.similarTotal ? `${best.similarHelped} of ${best.similarTotal}` : null,
    };
  }).filter(Boolean));
  clearChildren(holder);
  if (!rows.length) {
    holder.appendChild(paragraph("The record holds nothing that applies to these columns.", "muted"));
    return;
  }
  holder.appendChild(scrollingTable(rows));
  holder.appendChild(explainer("How to read this", [
    "Each row takes one model and one choice, and shows the option with the largest typical gain "
    + "(the median) over plain preparation. Plain means no scaling, gaps filled with the average, and "
    + "one column per category.",
    "Picking the best option after the fact flatters it a little, and a small gain is often noise. "
    + "Use this to decide what is worth testing, not as the answer.",
    ...(facts.categorical ? ["Few of the recorded datasets have category columns, so the encoding rows "
      + "rest on thin evidence."] : []),
    ...(facts.numericMissing ? [`The gap-filling rows come from experiments where ${100 * missingRate} percent `
      + "of the values were removed on purpose, the closest setting to your data."] : []),
    `Recorded datasets most like yours: ${similar.join(", ")}.`,
  ]));
}

// ------------------------------------------------------------ step 5: test

function stopTest() {
  if (state.worker) state.worker.terminate();
  state.worker = null;
  setRunning(false);
}

function setRunning(running) {
  byId("start").disabled = running;
  byId("stop").hidden = !running;
  byId("progress").hidden = !running;
}

function startTest() {
  const banner = byId("test-banner");
  clearChildren(banner);
  byId("results").hidden = true;
  const choice = currentChoice();
  const models = [...document.querySelectorAll('input[name="model"]:checked')].map((box) => box.value);
  if (!models.length) { showBanner(banner, "Pick at least one model to test."); return; }
  setRunning(true);
  state.startedAt = 0;
  byId("progress-bar").removeAttribute("value");
  byId("progress-text").textContent = "Starting...";
  if (!state.worker) {
    state.worker = new Worker("static/js/check-worker.js", { type: "module" });
  }
  state.worker.onerror = () => {
    stopTest();
    showBanner(banner, "The test could not start in this browser. A current version of Chrome, Edge, "
      + "Firefox or Safari is needed.");
  };
  state.worker.onmessage = ({ data }) => {
    if (data.type === "status") byId("progress-text").textContent = data.text;
    else if (data.type === "progress") showProgress(data);
    else if (data.type === "predictions") state.answer(data);
    else {
      setRunning(false);
      if (data.type === "error") showBanner(banner, data.message);
      else showResult(data.result, choice);
    }
  };
  state.worker.postMessage({
    request: {
      columns: choice.features, target: choice.target, task: choice.task, models, ordered: Boolean(choice.byDate),
      groups: choice.byGroup && choice.byGroup.values,
      include_selection: byId("include-selection").checked,
      csv: {
        filename: state.file.filename, delimiter: state.file.delimiter, decimal: state.file.decimal,
        ...(choice.byDate && { date_column: choice.byDate.column, day_first: choice.byDate.dayFirst }),
        ...(choice.byGroup && { group_column: choice.byGroup.column, group_is_text: choice.byGroup.isText }),
        drop_repeats: state.dropRepeats, sheet: state.file.sheet, header_row: state.file.headerRow,
      },
    },
  });
}

/** Ask the engine that ran the test for predictions; it still holds the rows. */
function askForPredictions(columns) {
  return new Promise((resolve, reject) => {
    if (!state.worker) { reject(new Error("The model is no longer loaded. Run the test again first.")); return; }
    state.answer = ({ answer, message }) => (answer ? resolve(answer) : reject(new Error(message)));
    state.worker.postMessage({ predict: { columns } });
  });
}

function showProgress({ done, total, label }) {
  const now = performance.now();
  if (!state.startedAt) state.startedAt = now;
  const bar = byId("progress-bar");
  bar.max = total;
  bar.value = done;
  // The first test starts the clock, so the estimate needs a second one.
  const left = done > 1 ? ((now - state.startedAt) / (done - 1)) * (total - done) / 1000 : null;
  const [model, ...rest] = label.split(": ");
  byId("progress-text").textContent = `Test ${done} of ${total}: ${MODEL_NAMES[model] || model}, ${rest.join(": ")}`
    + (left === null ? "" : `. About ${Math.max(1, Math.ceil(left))} seconds left.`);
}

// ----------------------------------------------------------------- results

/** One honest sentence or two: what to do, and how sure the test is. */
function verdictText(result, targetName) {
  const best = result.models.find((m) => m.model === result.best_model);
  const name = modelName(result.best_model, result.task);
  const beats = (a, b) => (result.higher_is_better ? a > b : a < b);
  const useful = true;
  const measured = result.holdout || {
    recommended: best.final.mean, plain: best.plain.mean, guess: result.guess,
  };
  if (result.evidence === "none") {
    return { kind: "unclear", text: `Nothing tested predicts "${targetName}" reliably better than ${guessName(result)}. `
      + "These columns may not hold what is needed, and preparation cannot fix that." };
  }
  const kept = best.final.kept.map((k) => optionName(k.component, k.level));
  if (result.evidence === "weak") {
    return { useful, unsure: true, kind: "unclear", text: `${name} with ${kept.join(" and ") || "plain preparation"} did best, and beat `
      + `${guessName(result)}, but not by enough to rule out luck. More rows would settle it.` };
  }
  if (!kept.length) {
    return { useful, kind: "null", text: `Use ${name} with plain preparation. No change tested was reliably better for it`
      + (best.plain.notes.length ? "." : ", so the extra steps are not worth adding.") };
  }
  const steps = kept.join(" and ");
  if (result.holdout && !beats(measured.recommended, measured.plain)) {
    return { useful, kind: "unclear", text: `${name} did best with ${steps}, but on rows it had never seen the change `
      + "made no improvement. Treat it as a tie and prefer the plain version." };
  }
  return { useful, kind: "positive", text: `Use ${name} with ${steps}. It was reliably better than plain preparation.` };
}

/** Say when the recommended model stopped early, and which scaling lets it finish. */
function unfinishedNote(best, digits) {
  if (!best.plain.notes.length || best.final.kept.some((k) => k.component === "scaling")) return "";
  const finished = best.tests.find((t) => t.component === "scaling" && !t.error && !t.notes.length);
  return "One caution: without scaling, this model reached its step limit before it finished fitting, and "
    + "scikit-learn will print a warning." + (finished
    ? ` With ${optionName("scaling", finished.level)} it finished, scoring ${fmt(finished.mean, digits)} `
      + `in testing against ${fmt(best.plain.mean, digits)} for plain preparation.`
    : "");
}

function showResult(result, choice) {
  const targetName = choice.target.name;
  const holder = byId("results");
  clearChildren(holder);
  const measure = result.task === "regression" ? "RMSE (average size of the error)" : "macro-F1";
  const digits = result.task === "regression" ? 4 : 3;

  const answer = card("What to do");
  const verdict = verdictText(result, targetName);
  answer.appendChild(paragraph(verdict.text, `verdict ${verdict.kind}`));
  if (result.holdout) {
    const tiles = document.createElement("div");
    tiles.className = "stat-strip";
    [[verdict.useful && !verdict.unsure ? "Recommended" : "Best model tested", "recommended"], ["Same model, plain preparation", "plain"],
      [guessName(result)[0].toUpperCase() + guessName(result).slice(1), "guess"]].forEach(([label, key]) =>
      tiles.appendChild(statTile(label, fmt(result.holdout[key], digits))));
    answer.appendChild(tiles);
    answer.appendChild(paragraph(`${measure} on ${result.ordered ? "the latest " : ""}${result.holdout.rows} rows${result.ordered ? "," : " that were"} set aside before any `
      + `testing. ${result.higher_is_better ? "Higher" : "Lower"} is better.`, "caption"));
    const luck = luckyNote(result);
    if (luck) answer.appendChild(paragraph(luck, "caption"));
    if (result.groups && result.groups.set_aside < FEW_GROUPS_ASIDE) {
      answer.appendChild(paragraph(`Those rows come from only ${result.groups.set_aside} groups by "${choice.byGroup.column}", so this score `
        + `could easily have come out higher or lower. The average in testing, over ${result.groups.tested} other groups, was `
        + `${fmt(result.models.find((m) => m.model === result.best_model).final.mean, digits)}.`, "caption"));
    }
  } else {
    answer.appendChild(paragraph(`There were too few ${result.groups ? "rows or groups" : "rows"} to set some aside for a final check, so treat `
      + "these scores as optimistic.", "caption"));
  }
  const best = result.models.find((m) => m.model === result.best_model);
  const unfinished = unfinishedNote(best, digits);
  if (unfinished) {
    const caution = document.createElement("div");
    showBanner(caution, unfinished, "info");
    answer.appendChild(caution);
  }
  if (result.task === "classification" && best.final.mean >= TOO_GOOD) {
    const warning = document.createElement("div");
    showBanner(warning, "This score is unusually high. Check that no column gives the answer away, such as "
      + "something recorded after the outcome was known.", "info");
    answer.appendChild(warning);
  }
  if (result.rows_used < result.rows_supplied) {
    answer.appendChild(paragraph(`To keep your browser responsive, ${result.rows_used.toLocaleString("en-ZA")} `
      + `of your ${result.rows_supplied.toLocaleString("en-ZA")} rows were used for this test: ${result.ordered ? "the most recent ones" : "a random pick"}.`, "caption"));
  }
  answer.appendChild(keepButton(() => keptEntry(result, {
    filename: state.file.filename, target: targetName, columns: choice.features.map((c) => c.name), leftOut: leftOutColumns(targetName),
    orderedBy: choice.byDate && choice.byDate.column, groupedBy: choice.byGroup && choice.byGroup.column, model: modelName(best.model, result.task),
    steps: best.final.kept.map((k) => optionName(k.component, k.level)), now: new Date(),
  })));
  holder.appendChild(answer);
  const models = modelsCard(result, measure, digits);
  holder.appendChild(codeCard(result));
  holder.appendChild(mistakesCard(result, targetName));
  holder.appendChild(importanceCard(result));
  holder.appendChild(reportCard(result, choice, verdict.text, models.querySelector("figure")));
  // A model no better than guessing has nothing to offer on new rows.
  if (verdict.useful) holder.appendChild(predictCard(result, choice, askForPredictions));
  holder.appendChild(models);
  holder.hidden = false;
  holder.focus({ preventScroll: true });
  holder.scrollIntoView({ block: "start" });
}

function save(text, filename, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function codeCard(result) {
  const node = card("The code");
  node.appendChild(paragraph("The recommended pipeline as a plain scikit-learn script. Put it beside your "
    + "file and run it.", "card-body"));
  const code = document.createElement("pre");
  code.className = "code-view";
  code.tabIndex = 0;
  code.setAttribute("aria-label", "Recommended pipeline code");
  code.textContent = result.code;
  const row = document.createElement("p");
  row.className = "button-row";
  row.appendChild(button("Download script", () => save(result.code, "pipeline.py", "text/x-python"), "btn-primary"));
  row.appendChild(copyButton(result.code));
  row.appendChild(button("Download all results", () => save(JSON.stringify(result, null, 2),
    "pipeline-lab-results.json", "application/json")));
  node.appendChild(row);
  node.appendChild(code);
  return node;
}

function copyButton(text) {
  const copy = button("Copy", async () => {
    try {
      await navigator.clipboard.writeText(text);
      copy.textContent = "Copied";
    } catch {
      copy.textContent = "Select the text and copy it";
    }
  });
  return copy;
}

const leftOutColumns = (targetName) => state.file.columns.map((c) => c.name)
  .filter((name) => name !== targetName && state.uses[name] === "ignore");

function reportCard(result, choice, verdict, figure) {
  const numeric = choice.features.filter((c) => c.kind === "number").length;
  const context = {
    filename: state.file.filename, target: choice.target.name, verdict, findings: state.findings, summary: summaryOf(choice), byDate: choice.byDate, byGroup: choice.byGroup,
    numeric, categorical: choice.features.length - numeric,
    leftOut: leftOutColumns(choice.target.name),
    copiesLeftOut: state.dropRepeats ? state.repeats.filter(Boolean).length : 0,
    date: new Date().toLocaleDateString("en-ZA", { day: "numeric", month: "long", year: "numeric" }),
  };
  const draft = `${methodsText(result, context)}\n\n${resultsText(result, context)}`;
  const chart = [...figure.querySelectorAll("svg, .chart-key")].map((node) => node.outerHTML).join("");
  const node = card("Write it up");
  node.appendChild(paragraph("A report to keep or print, and a draft of the methods and results in words. Check the draft, "
    + "put it in your own words, and follow your institution's rules on declaring the tools you used.", "card-body"));
  const row = document.createElement("p");
  row.className = "button-row";
  row.appendChild(button("Download report", () =>
    save(buildReport(result, context, chart), "pipeline-lab-report.html", "text/html"), "btn-primary"));
  const copy = copyButton(draft);
  copy.textContent = "Copy the draft text";
  row.appendChild(copy);
  node.appendChild(row);
  node.appendChild(explainer("Read the draft text", draft.split("\n\n")));
  return node;
}

function modelsCard(result, measure, digits) {
  const node = card("How the models compared");
  const scored = result.models.filter((m) => !m.error);
  const bars = (pick) => scored.map((m) => ({ x: modelName(m.model, result.task), mean: pick(m), n: result.folds }));
  node.appendChild(barChart(
    { "plain preparation": bars((m) => m.plain.mean), "after the changes kept": bars((m) => m.final.mean) },
    {
      xLabel: "model", yLabel: measure, higherIsBetter: result.higher_is_better, fromZero: true,
      caption: `Average over ${result.folds} rounds of testing on ${result.rows_tested} rows. `
        + `${guessName(result)[0].toUpperCase()}${guessName(result).slice(1)} scores ${fmt(result.guess, digits)}.`,
    },
  ));
  result.models.forEach((m) => {
    const name = modelName(m.model, result.task);
    if (m.error) {
      node.appendChild(paragraph(`${name} could not be scored: ${m.error}`, "muted"));
      return;
    }
    const kept = m.final.kept.map((k) => optionName(k.component, k.level)).join(", ") || "none";
    const rows = m.tests.map((t) => (t.error
      ? { Change: optionName(t.component, t.level), Score: "-", Gain: "-", "Rounds better": "-", Decision: `failed: ${t.error}` }
      : {
        Change: optionName(t.component, t.level),
        Score: fmt(t.mean, digits),
        Gain: (t.gain > 0 ? "+" : "") + fmt(t.gain, digits),
        "Rounds better": `${t.wins} of ${t.folds}`,
        Decision: t.identical ? "no effect" : t.kept ? "reliably better" : "not reliably better",
      }));
    const parts = rows.length ? [scrollingTable(rows)] : [paragraph("There was nothing to change for these columns.")];
    if (m.plain.notes.length) {
      parts.push(paragraph(`With plain preparation this model ${m.plain.notes.join(" and ")}, which scaling often fixes.`));
    }
    node.appendChild(explainer(`${name}: plain ${fmt(m.plain.mean, digits)}, `
      + `final ${fmt(m.final.mean, digits)}. Changes kept: ${kept}`, parts));
  });
  node.appendChild(explainer("How a change earns its place", [
    ...(result.ordered ? [
      `The latest fifth of the rows is set aside first. The rest is tested in ${result.folds} rounds. Each round learns from `
      + "the rows up to some date and is tested on the rows that came next. Preparation is fitted on the learning rows only.",
      "Rows with the same date keep the order they have in the file. If you are forecasting, also compare with repeating the "
      + "last known value, which this page does not test.",
    ] : result.groups ? [
      `About a fifth of the rows is set aside first, always as whole groups. The rest is split into ${result.folds} parts, and rows of `
      + "one group are never split between learning and testing. Preparation is fitted on the learning rows only.",
      "So the scores say how well this works for a group the model has never met. For one it already knows, it may do better.",
    ] : [`A fifth of the rows is set aside first. The rest is split into ${result.folds} parts, and each part takes `
      + "a turn as the test while the others are used for learning. Preparation is fitted on the learning rows only."]),
    `A change is kept when it wins at least ${Math.ceil(0.8 * result.folds)} of the ${result.folds} rounds and its `
    + "average gain is larger than its own uncertainty (one standard error). That is a rule for choosing, not a "
    + "proof: one dataset cannot show that a step works in general.",
    "The winner is then scored once on the rows set aside. That is the number to quote, because the others were "
    + "used to pick the winner.",
    `Ran on scikit-learn ${result.versions["scikit-learn"]} in your browser. Your own version may differ in the last decimals.`,
  ]));
  return node;
}

document.addEventListener("DOMContentLoaded", () => {
  byId("csv-file").addEventListener("change", (event) => useFile(event.target.files[0]));
  document.querySelectorAll(".example").forEach((node) =>
    node.addEventListener("click", () => useExample(node.dataset.example, node.dataset.target)));
  byId("target").addEventListener("change", targetChanged);
  byId("task").addEventListener("change", describe);
  byId("group-by").addEventListener("change", (event) => { groupBy(event.target.value || null); describe(); });
  byId("summary-detail").addEventListener("toggle", drawSummary);
  byId("start").addEventListener("click", startTest);
  byId("stop").addEventListener("click", stopTest);
  drawKept();
  byId("kept-file").addEventListener("change", (event) => {
    useKeptFile(event.target.files[0]);
    event.target.value = ""; // so the same file can be chosen again
  });
  const wanted = new URLSearchParams(window.location.search).get("example");
  const example = [...document.querySelectorAll(".example")].find((node) => node.dataset.example === wanted);
  if (example) example.click();
});
