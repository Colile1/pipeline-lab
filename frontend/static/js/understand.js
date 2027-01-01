// understand.js - explain a finished test: where the model goes wrong, and
// which columns it relies on.
//
// The first half has no page access, so browser/tests can run it directly.

/** What the model was compared with: the best answer possible without looking at any column. */
function guessName(result) {
  if (result.task === "regression") return "always giving the average";
  return result.guess_kind === "random" ? "guessing at random" : "always giving the most common answer";
}

/** Why a good score on the rows set aside was not believed, or "". */
function luckyNote({ evidence, higher_is_better: higher, holdout }) {
  if (evidence !== "none" || !holdout || (higher ? holdout.recommended <= holdout.guess : holdout.recommended >= holdout.guess)) return "";
  return "The best model did beat guessing on these rows, but not reliably in the rounds of testing before them, so this "
    + "looks like luck.";
}

const percent = (n, of) => (of ? `${Math.round((100 * n) / of)}%` : "-");

/** One plain sentence on the mistakes, from result.holdout. */
function mistakesText({ mistakes, rows }, target) {
  if (mistakes.points) {
    const size = rough(mistakes.typical);
    const lean = Math.abs(mistakes.bias) < 0.1 * mistakes.typical ? "They run high about as much as low."
      : `On average they run ${mistakes.bias > 0 ? "high" : "low"} by ${rough(Math.abs(mistakes.bias))}.`;
    return `Half of the predictions were within ${size} of the real "${target}". ${lean}`;
  }
  const { labels, table } = mistakes;
  const found = labels.map((label, i) => ({ label, right: table[i][i], rows: table[i].reduce((s, n) => s + n, 0) }))
    .filter((c) => c.rows && c.label !== null);
  const right = found.reduce((s, c) => s + c.right, 0) + (mistakes.pooled_correct || 0);
  const start = `${right} of the ${rows} rows set aside were predicted correctly.`;
  const worst = found.reduce((a, b) => (b.right / b.rows < a.right / a.rows ? b : a));
  if (worst.right === worst.rows) return start;
  return `${start} It does worst on "${worst.label}": it found ${worst.right} of ${worst.rows}.`;
}

/** The table of answers against predictions, as rows for a table. */
function mistakesRows({ mistakes }) {
  const { labels, table } = mistakes;
  const name = (label) => (label === null ? "all others" : label);
  return labels.map((label, i) => {
    const total = table[i].reduce((s, n) => s + n, 0);
    const right = label === null ? mistakes.pooled_correct : table[i][i];
    return { "Real answer": name(label), ...Object.fromEntries(labels.map((l, j) => [`Predicted ${name(l)}`, table[i][j]])),
      "Found correctly": total ? `${right} of ${total} (${percent(right, total)})` : "-" };
  }).filter((_, i) => table[i].some((n) => n));
}

/** One plain sentence on the columns, from result.importance. */
function importanceText(importance) {
  const matter = importance.filter((c) => c.matters);
  if (!matter.length) return "No single column made a clear difference on its own. The model may be using several that say the same thing.";
  const names = matter.slice(0, 3).map((c) => `"${c.name}"`);
  if (matter.length > 3) names.push(`${matter.length - 3} more`);
  const list = names.length < 2 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  const rest = importance.length - matter.length;
  return `The model clearly relies on ${list}.${rest ? ` For the other ${rest === 1 ? "column" : `${rest} columns`}, `
    + "any difference could be luck." : ""}`;
}

/** Round to three figures that mean something: 6.869 reads as 6.87. */
const rough = (value) => tidy(Number(value.toPrecision(3)));

/** Four or five round numbers covering low to high, for an axis. */
function roundTicks(low, high) {
  const raw = (high - low || 1) / 4, unit = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * unit).find((s) => s >= raw);
  const ticks = [];
  for (let i = Math.ceil(low / step); i * step <= high; i += 1) ticks.push(Number((i * step).toPrecision(12)));
  return ticks;
}

function importanceRows(importance, task) {
  const number = task === "regression";
  return importance.map((c) => ({ Column: c.name,
    [number ? "Error added when scrambled" : "Score lost when scrambled"]: number ? rough(Math.max(0, c.drop)) : fmt(Math.max(0, c.drop), 3),
    Verdict: c.matters ? "matters" : "no clear difference" }));
}

// ------------------------------------------------------------------ page

/** Real against predicted, with the line a perfect model would sit on. */
function predictedChart(points, target) {
  const W = 760, H = 340, pad = { top: 16, right: 16, bottom: 52, left: 72 };
  const all = points.flat();
  const low = all.reduce((a, b) => Math.min(a, b)), high = all.reduce((a, b) => Math.max(a, b));
  const span = high - low || 1;
  const x = (v) => pad.left + ((v - low) / span) * (W - pad.left - pad.right);
  const y = (v) => H - pad.bottom - ((v - low) / span) * (H - pad.top - pad.bottom);
  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart", role: "img",
    "aria-label": `Predicted against real ${target}, ${points.length} rows` });
  const text = (value, attrs) => {
    const node = svgEl("text", { class: "tick", ...attrs });
    node.textContent = value;
    svg.appendChild(node);
  };
  for (const v of roundTicks(low, high)) {
    svg.appendChild(svgEl("line", { x1: pad.left, x2: W - pad.right, y1: y(v), y2: y(v), stroke: "#e8eaed" }));
    text(tidy(v), { x: pad.left - 8, y: y(v) + 4, "text-anchor": "end" });
    text(tidy(v), { x: x(v), y: H - pad.bottom + 18, "text-anchor": "middle" });
  }
  svg.appendChild(svgEl("line", { x1: x(low), y1: y(low), x2: x(high), y2: y(high), stroke: "#5f6368", "stroke-dasharray": "6 4" }));
  points.forEach(([a, p]) => svg.appendChild(svgEl("circle", { cx: x(a), cy: y(p), r: 3.5, fill: "#1a73e8", "fill-opacity": 0.5 })));
  text(`real ${target}`, { x: (pad.left + W) / 2, y: H - 8, "text-anchor": "middle", class: "axis-title" });
  text("predicted", { x: 16, y: H / 2, "text-anchor": "middle", transform: `rotate(-90 16 ${H / 2})`, class: "axis-title" });
  const figure = document.createElement("figure");
  figure.className = "chart-figure";
  const caption = document.createElement("figcaption");
  caption.textContent = "Each dot is a row set aside. Dots on the dashed line were predicted exactly.";
  figure.append(svg, caption);
  return figure;
}

function mistakesCard(result, target) {
  const node = card("Where it goes wrong");
  if (!result.holdout) {
    node.appendChild(paragraph("There were too few to set some aside, and mistakes on rows the model has already seen "
      + "would look rarer than they are.", "card-body"));
    return node;
  }
  node.appendChild(paragraph(mistakesText(result.holdout, target), "verdict null"));
  const { points } = result.holdout.mistakes;
  node.appendChild(points ? predictedChart(points, target) : scrollingTable(mistakesRows(result.holdout)));
  if (!points) {
    node.appendChild(paragraph("Read across: each line is one real answer, and shows what the model said for those rows. Ask which "
      + "mistake costs more in your case, because the score treats them alike.", "caption"));
  }
  return node;
}

function importanceCard(result) {
  const node = card("Which columns matter");
  if (!result.importance) {
    node.appendChild(paragraph("This needs rows the model has not seen, and there were too few to set any aside.", "card-body"));
    return node;
  }
  node.appendChild(paragraph(importanceText(result.importance), "verdict null"));
  const most = result.importance.reduce((m, c) => Math.max(m, c.drop), 0);
  const table = buildTable(importanceRows(result.importance, result.task));
  table.querySelectorAll("tbody tr").forEach((tr, i) => {
    const bar = document.createElement("div");
    bar.className = result.importance[i].matters ? "size-bar" : "size-bar size-bar-unsure";
    bar.style.width = `${most > 0 ? Math.max(0, (100 * result.importance[i].drop) / most) : 0}%`;
    tr.children[1].appendChild(bar);
  });
  const wrap = document.createElement("div");
  wrap.className = "table-scroll";
  wrap.appendChild(table);
  node.appendChild(wrap);
  node.appendChild(explainer("How to read this", [
    "Each column in turn was scrambled in the rows set aside, ten times, and the model was scored again. The more the "
    + "score suffers, the more the model relies on that column.",
    "This is about this model on this data. It does not show that a column causes the answer.",
    "Columns that say nearly the same thing share the credit, so each can look unimportant while the pair matters.",
    "A column is marked as mattering when the loss is clearly larger than the luck of the scrambling. The grey bars are the rest, and a "
    + "long grey bar means the test could not tell. With few rows set aside, small "
    + "differences between columns mean little.",
  ]));
  return node;
}
