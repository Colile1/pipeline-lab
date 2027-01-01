// report.js - write a finished test up as text and as a page to keep.
//
// No page access in this file, so browser/tests can run it directly. Every
// number comes from the result the page is showing; nothing is worked out
// again here. `context` is what the visitor chose:
//   {filename, target, numeric, categorical, leftOut: [name],
//    copiesLeftOut, byDate: {column, span, undated} or null,
//    byGroup: {column, groups, ungrouped} or null, findings, summary: [number rows, category rows], verdict, date}

const METHOD_NAMES = {
  "scaling:standard": "standardisation", "scaling:minmax": "min-max scaling", "scaling:robust": "robust scaling",
  "imputation:median": "median imputation", "imputation:knn": "k-nearest-neighbour imputation (k = 5)",
  "encoding:ordinal": "ordinal encoding", "encoding:target": "cross-fitted target encoding",
  "selection:mutual_info": "keeping the half of the encoded columns with the most mutual information",
  "selection:rfe": "keeping half of the encoded columns by recursive elimination with a decision tree",
};
const MODEL_TERMS = {
  logreg: ["logistic regression", "linear regression"],
  svm: ["a support vector machine", "support vector regression"],
  random_forest: ["a random forest", "a random forest"],
  gradient_boosting: ["gradient boosting", "gradient boosting"],
};
const COUNTS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];

const words = (n) => COUNTS[n] || n.toLocaleString("en-ZA");
const plural = (n, one, many = `${one}s`) => `${words(n)} ${n === 1 ? one : many}`;
const sentence = (text) => text[0].toUpperCase() + text.slice(1);
const inWords = (list) => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`);
const modelTerm = (model, task) => MODEL_TERMS[model][task === "regression" ? 1 : 0];
const methodName = (component, level) => METHOD_NAMES[`${component}:${level}`] || level;
const metricTerm = (result) => (result.task === "regression" ? "root mean squared error (RMSE)" : "macro-averaged F1 score");
const shortMetric = (result) => (result.task === "regression" ? "RMSE" : "macro-F1");
const digitsFor = (result) => (result.task === "regression" ? 4 : 3);

/** A methods section in the past tense, for the visitor to edit. */
function methodsText(result, context) {
  const scored = result.models.filter((m) => !m.error);
  const rows = (n) => n.toLocaleString("en-ZA");
  const classes = result.task === "classification";
  const numbers = context.numeric > 0, categories = context.categorical > 0;
  const total = context.numeric + context.categorical;
  const columns = numbers && categories
    ? `${plural(total, "column")} (${words(context.numeric)} numeric and ${words(context.categorical)} categorical)`
    : plural(total, `${numbers ? "numeric" : "categorical"} column`);
  const data = [`The dataset held ${rows(result.rows_supplied)} rows with a known value of "${context.target}", described by `
    + `${columns}.`];
  if (context.copiesLeftOut) data.push(`Before this, ${plural(context.copiesLeftOut, "exact copy", "exact copies")} of earlier rows had been removed.`);
  if (context.leftOut.length) data.push(`${sentence(plural(context.leftOut.length, "column was", "columns were"))} left out: ${inWords(context.leftOut)}.`);
  if (result.rows_used < result.rows_supplied) data.push(result.ordered
    ? `The most recent ${rows(result.rows_used)} rows were used.` : `A random sample of ${rows(result.rows_used)} rows was used.`);
  if (result.ordered) {
    data.push(`Rows were put in date order by "${context.byDate.column}", from ${context.byDate.span.join(" to ")}`
      + `${context.byDate.undated ? `, after ${plural(context.byDate.undated, "row")} without a readable date had been left out` : ""}.`);
  }
  if (result.groups) {
    data.push(`The rows belonged to ${rows(context.byGroup.groups)} groups, identified by "${context.byGroup.column}"`
      + `${context.byGroup.ungrouped ? `, after ${plural(context.byGroup.ungrouped, "row")} without a group had been left out` : ""}.`);
  }

  const design = [];
  if (result.holdout) {
    design.push(result.ordered
      ? `The latest fifth of the rows (${rows(result.holdout.rows)}) was set aside before any model was compared.`
      : result.groups ? `Whole groups making up about a fifth of the rows (${rows(result.holdout.rows)} rows from ${rows(result.groups.set_aside)} groups) `
      + "were set aside before any model was compared."
      : `A fifth of the rows (${rows(result.holdout.rows)}) was set aside at random${classes ? ", stratified by class," : ""} `
      + "before any model was compared.");
  }
  design.push(`${result.holdout ? "The remaining" : "All"} ${rows(result.rows_tested)} rows were used in `
    + (result.ordered ? `${words(result.folds)} forward-chaining folds, each trained on earlier rows and tested on the rows that came next.`
      : result.groups ? `${classes ? "stratified " : ""}grouped ${words(result.folds)}-fold cross-validation, in which rows of one group were never `
      + `split between training and testing (${rows(result.groups.tested)} groups).`
      : `${classes ? "stratified " : ""}${words(result.folds)}-fold cross-validation with shuffled rows.`) + ` The score was the ${metricTerm(result)}.`);
  const terms = inWords(scored.map((m) => modelTerm(m.model, result.task)));
  design.push(`${sentence(terms)} ${scored.length === 1 ? "was" : "were"} fitted with the default `
    + `settings of scikit-learn ${result.versions["scikit-learn"]}`
    + `${classes && scored.some((m) => m.model === "logreg") ? ", except that logistic regression was allowed 1 000 iterations" : ""}.`);

  const plain = [numbers && "no scaling", result.changes.imputation && "missing numbers replaced by the mean",
    categories && "one binary column per category"].filter(Boolean);
  const tested = Object.entries(result.changes).flatMap(([component, levels]) => levels.map((level) => methodName(component, level)));
  const prepare = [`The reference preparation used ${inWords(plain)}.`];
  if (tested.length) {
    prepare.push(`One choice at a time was then changed, on the same folds: ${inWords(tested)}.`);
    prepare.push("All preparation was fitted on the training folds only.");
    prepare.push(`A change was kept when it improved the score in at least ${words(Math.ceil(0.8 * result.folds))} of the `
      + `${words(result.folds)} folds and its mean gain was larger than one standard error of the fold differences. This is a rule `
      + "for choosing and not a significance test.");
  } else prepare.push("All preparation was fitted on the training folds only.");
  if (result.holdout) {
    prepare.push(`${scored.length > 1 ? "The model with the best mean score" : "The chosen version"} was then fitted on the ${rows(result.rows_tested)} rows and scored once on the rows set aside.`);
  }
  return [data, design, prepare].map((part) => part.join(" ")).join("\n\n");
}

/** What was found, with the numbers the page shows. */
function resultsText(result, context) {
  const best = result.models.find((m) => m.model === result.best_model);
  const digits = digitsFor(result), unit = shortMetric(result);
  const steps = best.final.kept.map((k) => methodName(k.component, k.level));
  const out = [`The best mean cross-validated score came from ${modelTerm(best.model, result.task)} with `
    + `${steps.length ? inWords(steps) : "the reference preparation"} (${unit} ${fmt(best.final.mean, digits)}, `
    + `standard deviation ${fmt(best.final.sd, digits)} over ${words(result.folds)} folds).`];
  if (!steps.length && best.tests.length) out.push("No change of preparation met the rule for being kept for this model.");
  const guess = result.task === "regression" ? "always predicting the mean"
    : result.guess_kind === "random" ? "guessing at random in the proportions of the classes" : "always predicting the most common class";
  if (result.holdout) {
    out.push(`On the ${result.holdout.rows} rows set aside it scored ${fmt(result.holdout.recommended, digits)}`
      + `${steps.length ? `, against ${fmt(result.holdout.plain, digits)} for the same model with the reference preparation` : ""}`
      + `, and ${guess} scored ${fmt(result.holdout.guess, digits)}.`);
  } else {
    out.push(`In the same folds' rows, ${guess} scored ${fmt(result.guess, digits)}. No rows were set aside, because there were `
      + "too few, so the score of the chosen model is likely to be optimistic.");
  }
  if (best.plain.notes.length && !best.final.kept.some((k) => k.component === "scaling")) {
    out.push("Without scaling, this model reached its iteration limit before it converged.");
  }
  return out.join(" ");
}

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function htmlTable(rows) {
  const names = Object.keys(rows[0]);
  const line = (tag, cells) => `<tr>${cells.map((c) => `<${tag}>${escapeHtml(c)}</${tag}>`).join("")}</tr>`;
  return `<table><thead>${line("th", names)}</thead><tbody>${rows.map((r) => line("td", names.map((n) => r[n]))).join("")}</tbody></table>`;
}

const REPORT_STYLE = `body{font:15px/1.6 Arial,sans-serif;color:#202124;max-width:820px;margin:32px auto;padding:0 16px}
h1{font-size:24px;font-weight:400}h2{font-size:17px;font-weight:500;margin-top:32px}
table{border-collapse:collapse;width:100%;margin:8px 0}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid #dadce0;overflow-wrap:anywhere}
.answer{border-left:4px solid #1a73e8;background:#f8f9fa;padding:12px 16px;font-size:17px}
.note{color:#5f6368;font-size:13px}pre{background:#f8f9fa;border:1px solid #dadce0;padding:12px;white-space:pre-wrap;font-size:12px}
svg{width:100%;height:auto}.tick,.axis-title{font-size:12px;fill:#5f6368}.key-item{margin-right:16px}
.key-swatch{display:inline-block;width:12px;height:12px;margin-right:6px}@media print{body{margin:0}h2{break-after:avoid}table,svg,pre{break-inside:avoid}}`;

/**
 * The whole report as one HTML page that needs nothing else to open.
 * chart - markup of a chart this site drew, already safe, or "".
 */
function buildReport(result, context, chart = "") {
  const digits = digitsFor(result), unit = shortMetric(result);
  const kept = (m) => m.final.kept.map((k) => methodName(k.component, k.level)).join(" and ") || "none";
  const scored = result.models.filter((m) => !m.error);
  const tests = scored.flatMap((m) => m.tests.filter((t) => !t.error).map((t) => ({
    Model: modelTerm(m.model, result.task).replace(/^a /, ""), Change: methodName(t.component, t.level),
    [`Mean ${unit}`]: fmt(t.mean, digits), Gain: (t.gain > 0 ? "+" : "") + fmt(t.gain, digits),
    "Folds better": `${t.wins} of ${t.folds}`, Kept: t.kept ? "met the rule" : "no",
  })));
  const h = result.holdout;
  const paragraphs = (text) => text.split("\n\n").map((p) => `<p>${escapeHtml(p)}</p>`).join("");
  const section = (title, body) => (body ? `<h2>${title}</h2>${body}` : "");
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Data preparation report: ${escapeHtml(context.filename)}</title><style>${REPORT_STYLE}</style></head><body>
<h1>Data preparation report</h1>
<p class="note">${escapeHtml(context.filename)}, predicting "${escapeHtml(context.target)}". Made on ${escapeHtml(context.date)} with
Pipeline Lab (https://colile1.github.io/pipeline-lab/). It holds column names, scores and a few cell values, but no rows from the file.</p>
<p class="answer">${escapeHtml(context.verdict)}</p>
${section("Score of the recommendation", h ? htmlTable([{ "Scored on": `${result.ordered ? "the latest " : ""}${h.rows} rows${result.ordered ? "," : ""} set aside before testing`,
    [`${result.beats_guess === false ? "Best model tested" : "Recommended"} (${unit})`]: fmt(h.recommended, digits), "Same model, plain preparation": fmt(h.plain, digits),
    [sentence(guessName(result))]: fmt(h.guess, digits) }]) : "<p>Too few rows to set some aside, so the scores below are likely to be optimistic.</p>")}
${h && h.mistakes ? section("Where it goes wrong", `<p>${escapeHtml(mistakesText(h, context.target))}</p>`
    + (h.mistakes.points ? "" : htmlTable(mistakesRows(h)))) : ""}
${result.importance ? section("Which columns matter", `<p>${escapeHtml(importanceText(result.importance))}</p>`
    + htmlTable(importanceRows(result.importance, result.task)) + `<p class="note">Each column was scrambled ten times in the rows set aside. The
more the score suffers, the more this model relies on it. It does not show that a column causes the answer.</p>`) : ""}
${section("How the models compared", chart + htmlTable(scored.map((m) => ({
    Model: modelTerm(m.model, result.task).replace(/^a /, ""), [`Plain ${unit}`]: fmt(m.plain.mean, digits),
    [`Final ${unit}`]: fmt(m.final.mean, digits), "Standard deviation": fmt(m.final.sd, digits), "Changes kept": kept(m) })))
    + `<p class="note">Mean over ${result.folds} folds of ${result.rows_tested} rows. ${result.higher_is_better ? "Higher" : "Lower"} is better.</p>`)}
${section("Every change that was tested", tests.length ? htmlTable(tests) : "")}
${section("Draft methods text", `<p class="note">A starting point. Check it, put it in your own words, and follow your institution's rules
on declaring the tools you used.</p>${paragraphs(methodsText(result, context))}`)}
${section("Draft results text", paragraphs(resultsText(result, context)))}
${section("The data", (context.summary || []).filter((rows) => rows.length).map(htmlTable).join(""))}
${section("Problems found in the data", context.findings.length ? htmlTable(context.findings.map((f) => ({
    Level: f.level === "fix" ? "Fix first" : "Worth a look", Found: f.title, "Why it matters": f.why }))) : "<p>No common problems were found.</p>")}
${section("Limits", `<ul><li>This is one dataset. It cannot show that a step works in general.</li>
<li>Models were not tuned. A tuned model may rank differently.</li>
<li>${result.ordered ? "Rows were tested in date order. A change after the last date in the file cannot show in these scores."
    : result.groups ? "Groups were kept together, so the scores are about new groups. With few groups, they are uncertain."
    : "Rows were mixed at random. If you want to predict the future from dated rows, expect worse scores."}</li>
<li>The data check finds problems that show in the file. It cannot tell whether the data is correct or was collected fairly.</li></ul>`)}
${section("Code", `<pre>${escapeHtml(result.code)}</pre>`)}
</body></html>
`;
}
