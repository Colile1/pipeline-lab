// predict.js - use the recommended model on a second file.
//
// The first half has no page access, so browser/tests can run it directly.
// The model itself is refitted and asked in check-worker.js.

const MAX_PREDICT_ROWS = 20000;
const PREVIEW_ROWS = 10;

/**
 * Read a second file the way the first one was read.
 * Inputs: parse - reads the file given {kinds, keepRows}; first - the parsed first file; features - the
 * columns the model uses, [{name, kind}]; targetName - what it predicts.
 * Output: {file, columns} where columns can go to the engine.
 * Raises: an Error worded for the person who chose the file.
 */
async function readNewRows(parse, first, features, targetName) {
  const kinds = Object.fromEntries(first.columns.map((c) => [c.name, c.kind]));
  delete kinds[targetName]; // an old answer, if there is one, is not used
  const file = await parse({ kinds, keepRows: true });
  const missing = features.filter((f) => !file.columns.some((c) => c.name === f.name)).map((f) => f.name);
  if (missing.length) {
    throw new Error(`The file has no column called ${missing.map((n) => `"${n}"`).join(", ")}. It needs the same `
      + "column names as the first file, spelled the same way.");
  }
  if (file.rows > MAX_PREDICT_ROWS) {
    throw new Error(`The file has ${file.rows.toLocaleString("en-ZA")} rows. The most this page can predict at once is `
      + `${MAX_PREDICT_ROWS.toLocaleString("en-ZA")}.`);
  }
  return {
    file,
    columns: features.map((f) => ({ name: f.name, kind: f.kind, values: file.columns.find((c) => c.name === f.name).values })),
  };
}

function predictionName(names, targetName) {
  let name = `predicted_${targetName}`;
  while (names.includes(name)) name += "_new";
  return name;
}

/** The visitor's own rows, untouched, with the prediction added as a last column. */
function withPredictions(file, predictions, targetName) {
  const names = file.columns.map((c) => c.name);
  const cell = (value) => {
    const text = String(value);
    return /["\r\n]/.test(text) || text.includes(file.delimiter) || text !== text.trim()
      ? `"${text.replaceAll('"', '""')}"` : text;
  };
  const answer = (v) => (typeof v === "number" ? String(v).replace(".", file.decimal) : v);
  const lines = [[...names, predictionName(names, targetName)],
    ...file.raw.map((row, i) => [...row, answer(predictions[i])])];
  // The mark at the start tells Excel the file is UTF-8.
  return `\uFEFF${lines.map((row) => row.map(cell).join(file.delimiter)).join("\r\n")}\r\n`;
}

/** What to be careful about: values the model never met while learning. */
function unfamiliarText(unfamiliar, rows) {
  if (!unfamiliar.rows) return "";
  const parts = unfamiliar.columns.slice(0, 5).map((c) => (c.kind === "category"
    ? `"${c.name}" has a value not seen before in ${c.rows}` : `"${c.name}" is outside the range seen before in ${c.rows}`));
  return `Be careful with ${unfamiliar.rows.toLocaleString("en-ZA")} of the ${rows.toLocaleString("en-ZA")} rows. The model never `
    + `met values like theirs: ${parts.join(", ")}.`;
}

// ------------------------------------------------------------------ page

/** The card offering predictions. `ask` sends columns to the engine and resolves with its answer. */
function predictCard(result, choice, ask) {
  const node = card("Predict new rows");
  const target = choice.target.name;
  node.appendChild(paragraph(`Choose a file with the same columns, with or without "${target}". The recommended model learns `
    + `from ${result.rows_used < result.rows_supplied ? "the sampled rows" : "all the rows"} you gave, including those set aside, and fills in `
    + `"${target}" for each new row. This file stays on your computer too.`, "card-body"));
  const field = document.createElement("div");
  field.className = "field-row";
  const label = document.createElement("label");
  label.htmlFor = "new-rows";
  label.textContent = "File with new rows";
  const input = document.createElement("input");
  input.type = "file";
  input.id = "new-rows";
  input.accept = byId("csv-file").accept;
  field.append(label, input);
  const out = document.createElement("div");
  out.setAttribute("role", "status");
  node.append(field, out);

  input.addEventListener("change", async () => {
    const chosen = input.files[0];
    if (!chosen) return;
    clearChildren(out);
    out.appendChild(paragraph("Predicting...", "caption"));
    try {
      const { sheets, parse } = await openFile(chosen);
      // The sheet with the same name as last time, or else the first one.
      const sheet = sheets.includes(state.file.sheet) ? state.file.sheet : sheets[0];
      const { file, columns } = await readNewRows((options) => parse(options, sheet), state.file, choice.features, target);
      const answer = await ask(columns);
      clearChildren(out);
      showPredictions(out, { result, file, answer, target, name: chosen.name });
    } catch (err) {
      clearChildren(out);
      showBanner(out, err.message);
    }
    input.value = ""; // so the same file can be chosen again after a correction
  });
  return node;
}

function showPredictions(out, { result, file, answer, target, name }) {
  const { predictions } = answer;
  const rows = predictions.length;
  let summary;
  if (result.task === "classification") {
    const counts = [...countBy(predictions)].sort((a, b) => b[1] - a[1]);
    summary = counts.slice(0, 6).map(([v, n]) => `"${v}" for ${n.toLocaleString("en-ZA")}`).join(", ")
      + (counts.length > 6 ? ` and ${counts.length - 6} more` : "");
  } else {
    const [low, high] = predictions.reduce(([a, b], v) => [Math.min(a, v), Math.max(b, v)], [Infinity, -Infinity]);
    summary = `from ${low} to ${high}, with ${median(predictions)} in the middle`;
  }
  out.appendChild(paragraph(`Predicted ${rows.toLocaleString("en-ZA")} ${rows === 1 ? "row" : "rows"}: ${summary}.`, "verdict null"));
  const caution = unfamiliarText(answer.unfamiliar, rows);
  if (caution) {
    const banner = document.createElement("div");
    showBanner(banner, caution, "info");
    out.appendChild(banner);
  }
  const typical = result.holdout ? result.holdout.recommended : result.models.find((m) => m.model === result.best_model).final.mean;
  out.appendChild(paragraph((result.task === "regression"
    ? `Expect errors. In testing they were typically about ${fmt(typical, 4)} in size (RMSE).`
    : `Expect some of these to be wrong. In testing this model scored ${fmt(typical, 3)} macro-F1, where 1 is perfect.`)
    + " Do not let a prediction alone decide anything about a person.", "caption"));
  const shown = file.columns.slice(0, 4).map((c, i) => [c.name, i]);
  const column = predictionName(file.columns.map((c) => c.name), target);
  out.appendChild(scrollingTable(file.raw.slice(0, PREVIEW_ROWS).map((row, r) => ({
    Row: r + 1, ...Object.fromEntries(shown.map(([n, i]) => [n, row[i] || "-"])), [column]: predictions[r],
  }))));
  const buttons = document.createElement("p");
  buttons.className = "button-row";
  buttons.appendChild(button("Download with predictions", () => save(withPredictions(file, predictions, target),
    `${name.replace(/\.[^.]*$/, "")}-predicted.csv`, "text/csv"), "btn-primary"));
  out.appendChild(buttons);
}
