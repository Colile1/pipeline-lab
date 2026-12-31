// csv.js - read a CSV in the browser and describe its columns.
//
// No page access in this file, so browser/tests can run it directly. The
// parsed columns are also what the in-browser Python receives, so the
// profile shown and the data tested can never be two readings of one file.

const MISSING_WORDS = new Set(["", "?", "na", "n/a", "nan", "null", "none", "#n/a", "-nan"]);
const MAX_INFERRED_CLASSES = 20; // as backend/app/uploads/validate.py
const MAX_CATEGORIES = 50;

/** Split CSV text into rows of cells, honouring quotes. */
function splitCsv(text, delimiter) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false;
    } else if (ch === '"' && cell.trim() === "") {
      quoted = true;
      cell = "";
    } else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i += 1;
      row.push(cell);
      if (row.length > 1 || row[0].trim() !== "") rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (quoted) throw new Error("A quoted cell is never closed, so the file cannot be read reliably.");
  row.push(cell);
  if (row.length > 1 || row[0].trim() !== "") rows.push(row);
  return rows;
}

/** The separator that splits the header into the most cells. */
function detectDelimiter(text) {
  const header = text.slice(0, 20000);
  let best = ",", most = 0;
  [",", ";", "\t"].forEach((candidate) => {
    let first = [];
    try { [first = []] = splitCsv(header.split(/\r?\n/, 1)[0], candidate); } catch { /* not this one */ }
    if (first.length > most) { best = candidate; most = first.length; }
  });
  return best;
}

const PLAIN_NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;
const COMMA_NUMBER = /^[+-]?\d+,\d+$/;

/**
 * Parse CSV text into typed columns.
 * Inputs: text; kinds - {column: kind} already decided by an earlier file,
 * so a second file is read the same way; keepRows - also return the cells
 * as written, as `raw`.
 * Output: {delimiter, decimal, rows, columns: [{name, kind, values}]} with
 * null for a missing cell and kind "number" or "category".
 * Raises: an Error worded for the person who chose the file.
 */
function parseCsv(text, { kinds = {}, keepRows = false } = {}) {
  const clean = text.replace(/^\uFEFF/, "");
  const delimiter = detectDelimiter(clean);
  return typeTable(splitCsv(clean, delimiter), { delimiter, kinds, keepRows });
}

/** Type the columns of a table given as rows of text, header first. Output as parseCsv. */
function typeTable([header, ...body], { delimiter, kinds = {}, keepRows = false }) {
  if (!header || header.length < 2) {
    throw new Error("Only one column was found. The file needs a header row and at least two columns, "
      + "separated by commas, semicolons or tabs.");
  }
  if (!body.length) throw new Error("The file has a header row but no data rows.");
  const names = header.map((name) => name.trim());
  if (names.some((name) => !name)) throw new Error("A column in the header row has no name.");
  const repeated = names.find((name, i) => names.indexOf(name) !== i);
  if (repeated) throw new Error(`Two columns are both called "${repeated}".`);
  const uneven = body.findIndex((row) => row.length !== names.length);
  if (uneven >= 0) {
    throw new Error(`Data row ${uneven + 1} has ${body[uneven].length} cells but the header has `
      + `${names.length}. Check for a stray separator in that row.`);
  }

  const raw = names.map((_, c) => body.map((row) => {
    const cell = row[c].trim();
    return MISSING_WORDS.has(cell.toLowerCase()) ? null : cell;
  }));
  // Excel in South Africa and much of Europe writes 1,5 for one and a half.
  const commaDecimals = delimiter !== "," && raw.some((column) => {
    const present = column.filter((v) => v !== null);
    return present.some((v) => COMMA_NUMBER.test(v))
      && present.every((v) => COMMA_NUMBER.test(v) || PLAIN_NUMBER.test(v));
  });
  const toNumber = (v) => Number(commaDecimals ? v.replace(",", ".") : v);
  const isNumber = (v) => PLAIN_NUMBER.test(v) || (commaDecimals && COMMA_NUMBER.test(v));
  const columns = names.map((name, c) => {
    const present = raw[c].filter((v) => v !== null);
    if (kinds[name] === "number") {
      const bad = raw[c].findIndex((v) => v !== null && !isNumber(v));
      if (bad >= 0) {
        throw new Error(`"${name}" holds numbers in the first file, but data row ${bad + 1} here has "${raw[c][bad]}".`);
      }
    }
    const number = kinds[name] ? kinds[name] === "number" : present.length > 0 && present.every(isNumber);
    return {
      name,
      kind: number ? "number" : "category",
      values: number ? raw[c].map((v) => (v === null ? null : toNumber(v))) : raw[c],
    };
  });
  return { delimiter, decimal: commaDecimals ? "," : ".", rows: body.length, columns, ...(keepRows ? { raw: body } : {}) };
}

/** Describe one column, with a reason when it should be ignored. */
function describeColumn(column) {
  const present = column.values.filter((v) => v !== null);
  const distinct = new Set(present).size;
  const missing = column.values.length - present.length;
  let ignore = "";
  if (!present.length) ignore = "every cell is empty";
  else if (distinct === 1) ignore = "every value is the same";
  else if (column.kind === "category" && distinct > 0.9 * present.length && distinct > 20) {
    ignore = "almost every value is different, like a name, a date or an ID";
  } else if (column.kind === "category" && distinct > MAX_CATEGORIES) {
    ignore = `${distinct} different values is too many to treat as categories`;
  } else if (column.kind === "number" && distinct === present.length && distinct > 20
      && present.every((v, i) => i === 0 || v === present[i - 1] + 1)) {
    ignore = "it counts up by one, like a row number";
  }
  return { distinct, missing, ignore };
}

/** Classification or regression, by the rule the full app uses for uploads. */
function inferTask(column) {
  const present = column.values.filter((v) => v !== null);
  if (column.kind !== "number") return "classification";
  return present.every(Number.isInteger) && new Set(present).size <= MAX_INFERRED_CLASSES
    ? "classification" : "regression";
}

function median(values) {
  const ordered = [...values].sort((a, b) => a - b);
  const mid = Math.floor(ordered.length / 2);
  return ordered.length % 2 ? ordered[mid] : (ordered[mid - 1] + ordered[mid]) / 2;
}

function standardDeviation(values) {
  const present = values.filter((v) => v !== null);
  const mean = present.reduce((sum, v) => sum + v, 0) / present.length;
  return Math.sqrt(present.reduce((sum, v) => sum + (v - mean) ** 2, 0) / (present.length - 1));
}

/** Facts about the chosen feature columns that decide which advice applies. */
function profile(features, target) {
  const numbers = features.filter((c) => c.kind === "number");
  const cells = features.length * target.values.length;
  const blanks = features.reduce((sum, c) => sum + c.values.filter((v) => v === null).length, 0);
  const spreads = numbers.map((c) => standardDeviation(c.values)).filter((s) => Number.isFinite(s));
  const typical = spreads.length > 1 ? median(spreads) : 0;
  return {
    rows: target.values.length,
    features: features.length,
    numeric: numbers.length,
    categorical: features.length - numbers.length,
    missingShare: cells ? blanks / cells : 0,
    numericMissing: numbers.some((c) => c.values.includes(null)),
    scaleRatio: typical > 0 ? Math.max(...spreads) / typical : 1,
  };
}

/** The recorded datasets most like this one: size, width and share of categories. */
function similarDatasets(datasets, facts, task, count = 5) {
  const place = (rows, features, categorical) =>
    [Math.log10(rows), Math.log10(features), 2 * (categorical / features)];
  const here = place(facts.rows, facts.features, facts.categorical);
  return Object.entries(datasets)
    .filter(([, d]) => d.task === task)
    .map(([name, d]) => {
      const there = place(d.n_rows_before_deletion, d.n_features_raw, d.n_categorical);
      return { name, distance: Math.hypot(...there.map((v, i) => v - here[i])) };
    })
    .sort((a, b) => a.distance - b.distance)
    .slice(0, count)
    .map((d) => d.name);
}

/** Median gain and win count per option, best first. */
function summariseEffects(effects, { choice, model, task, missingRate = null, similar = [] }) {
  const options = new Map();
  effects.filter((e) => e.choice === choice && e.model === model && e.task === task
      && (choice !== "imputation" || e.missing_rate === missingRate))
    .forEach((e) => options.set(e.option, [...(options.get(e.option) || []), e]));
  return [...options].map(([option, list]) => {
    const near = list.filter((e) => similar.includes(e.dataset));
    return {
      option,
      typical: median(list.map((e) => e.gain)),
      helped: list.filter((e) => e.gain > 0).length,
      total: list.length,
      similarHelped: near.filter((e) => e.gain > 0).length,
      similarTotal: near.length,
    };
  }).sort((a, b) => b.typical - a.typical);
}
