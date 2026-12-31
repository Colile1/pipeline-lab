// health.js - look for problems in the data before any model is trained.
//
// No page access in this file, so browser/tests can run it directly.
// inspect() returns findings; check.js shows them. A finding is
// {level, title, why, column?, action?}:
//   level  "fix"  - scores cannot be trusted until this is dealt with
//          "look" - may be fine, but the visitor should decide
//   action "ignore" (leave the column out), "dedupe" (leave repeats out),
//          "order" (test in the order of this column of dates) or "group"
//          (keep rows with the same value in this column together)

const LEAK_SAMPLE = 5000;      // rows used when looking for a leaked answer
const LEAK_SHARE = 0.95;       // share of the guessing error one column removes
const MOSTLY_EMPTY = 0.5;
const NUMBER_SHARE = 0.8;      // text column that is this numeric is suspicious
const SMALL_GROUP_ROWS = 7;    // fewer cannot fill five folds after a fifth is set aside
const SMALL_GROUP_SHARE = 0.1;
const FEW_ROWS = 150;          // as HOLDOUT_MIN_ROWS in browser/advisor.py
const TOO_FEW_ROWS = 40;       // as MIN_ROWS in browser/advisor.py
const STAND_INS = [-9999, -999, -99, 99, 999, 9999, 99999];

const present = (values) => values.filter((v) => v !== null);
const quoted = (names) => names.map((n) => `"${n}"`).join(", ");
const several = (n, one, many) => `${n.toLocaleString("en-ZA")} ${n === 1 ? one : many}`;

function countBy(values) {
  const counts = new Map();
  values.forEach((v) => counts.set(v, (counts.get(v) || 0) + 1));
  return counts;
}

/**
 * Give every row a group label. A category, a common number and a blank are
 * each a group; rare numbers are pooled with their neighbours, because one
 * row alone cannot show a pattern.
 */
function groupRows(column) {
  const { values } = column;
  if (column.kind !== "number") return values;
  const counts = countBy(present(values));
  const enough = Math.max(5, Math.ceil(values.length / 50));
  const labels = new Map([[null, null]]);
  let label = 0, held = 0;
  [...counts.keys()].sort((x, y) => x - y).forEach((v) => {
    const rows = counts.get(v);
    if ((rows >= enough && held) || held >= enough) { label += 1; held = 0; }
    labels.set(v, label);
    held += rows;
    if (rows >= enough) { label += 1; held = 0; }
  });
  return values.map((v) => labels.get(v));
}

/**
 * How much of the guessing error one column removes on its own, 0 to 1.
 * Each row is predicted from the OTHER rows in its group, so a column of
 * names or IDs, where every group has one row, scores nothing.
 */
function answerShare(column, target, task) {
  const step = Math.max(1, Math.ceil(target.length / LEAK_SAMPLE));
  const pick = (values) => values.filter((_, i) => i % step === 0);
  const answers = pick(target);
  const groups = groupRows({ kind: column.kind, values: pick(column.values) });
  const members = new Map();
  groups.forEach((g, i) => {
    if (!members.has(g)) members.set(g, []);
    members.get(g).push(answers[i]);
  });
  if (members.size < 2) return 0;

  if (task === "classification") {
    const most = Math.max(...countBy(answers).values());
    const guessing = answers.length - most;
    let wrong = 0;
    members.forEach((inside) => {
      const counts = [...countBy(inside)];
      counts.forEach(([answer, rows]) => {
        const rival = Math.max(0, ...counts.filter(([a]) => a !== answer).map(([, n]) => n));
        if (rows - 1 <= rival) wrong += rows;
      });
    });
    return guessing ? 1 - wrong / guessing : 0;
  }
  const mean = answers.reduce((s, v) => s + v, 0) / answers.length;
  const spread = answers.reduce((s, v) => s + (v - mean) ** 2, 0);
  let error = 0;
  members.forEach((inside) => {
    const sum = inside.reduce((s, v) => s + v, 0);
    inside.forEach((v) => {
      const guess = inside.length > 1 ? (sum - v) / (inside.length - 1) : mean;
      error += (v - guess) ** 2;
    });
  });
  const byGroup = spread ? 1 - error / spread : 0;
  return Math.max(byGroup, column.kind === "number" ? straightLine(pick(column.values), answers) : 0);
}

/** Squared correlation, for a column that is the answer in other units. */
function straightLine(xs, ys) {
  const pairs = xs.map((x, i) => [x, ys[i]]).filter(([x]) => x !== null);
  if (pairs.length < 0.5 * xs.length || pairs.length < 3) return 0;
  const mean = (k) => pairs.reduce((s, p) => s + p[k], 0) / pairs.length;
  const [mx, my] = [mean(0), mean(1)];
  let xy = 0, xx = 0, yy = 0;
  pairs.forEach(([x, y]) => { xy += (x - mx) * (y - my); xx += (x - mx) ** 2; yy += (y - my) ** 2; });
  return xx && yy ? (xy * xy) / (xx * yy) : 0;
}

/** True for each row that repeats an earlier row in every column. */
function repeatedRows(columns) {
  const seen = new Set();
  return columns[0].values.map((_, i) => {
    const key = JSON.stringify(columns.map((c) => c.values[i]));
    if (seen.has(key)) return true;
    seen.add(key);
    return false;
  });
}

function rowFindings(file, features, target, repeats, dropRepeats) {
  const out = [];
  const count = repeats.filter(Boolean).length;
  if (count && dropRepeats) {
    out.push({ level: "look", action: "dedupe", title: `${several(count, "repeated row is", "repeated rows are")} left out`,
      why: "The downloaded script leaves them out too." });
  } else if (count) {
    out.push({ level: "look", action: "dedupe",
      title: `${several(count, "row is", "rows are")} an exact copy of an earlier row`,
      why: "A copy can land in both the learning and the testing part, which makes scores look better than "
        + "they are. Leave copies out unless each one really is a separate case." });
  }
  const answers = new Map();
  target.values.forEach((answer, i) => {
    if (answer === null) return;
    const key = JSON.stringify(features.map((c) => c.values[i]));
    answers.set(key, (answers.get(key) || new Set()).add(answer));
  });
  const clashes = [...answers.values()].filter((set) => set.size > 1).length;
  if (clashes && features.length) {
    out.push({ level: "look", title: `${several(clashes, "set of facts has", "sets of facts have")} more than one answer`,
      why: `Rows that match in every column used differ in "${target.name}". No model can get all of them `
        + "right. A column that explains the difference may be missing." });
  }
  return out;
}

function sizeFindings(rows, features, target, task) {
  const out = [];
  if (rows < TOO_FEW_ROWS) {
    out.push({ level: "fix", title: `Only ${several(rows, "row has", "rows have")} an answer`,
      why: `At least ${TOO_FEW_ROWS} are needed before a score means anything.` });
  } else if (rows < FEW_ROWS) {
    out.push({ level: "look", title: `${rows} rows is a small dataset`,
      why: `Below ${FEW_ROWS} rows nothing is set aside for a final check, so scores will be optimistic.` });
  }
  if (rows >= TOO_FEW_ROWS && features.length && rows < 10 * features.length) {
    out.push({ level: "look", title: `There are ${features.length} columns for only ${rows} rows`,
      why: "With fewer than about ten rows per column, a model can find patterns that are only chance. "
        + "Leave out columns you do not expect to matter." });
  }
  if (task !== "classification") return out;
  const groups = [...countBy(present(target.values))].sort((a, b) => a[1] - b[1]);
  const tiny = groups.filter(([, n]) => n < SMALL_GROUP_ROWS);
  if (groups.length < 2) {
    out.push({ level: "fix", title: `"${target.name}" has only one value`, why: "There is nothing to predict." });
  } else if (tiny.length) {
    out.push({ level: "fix",
      title: `${several(tiny.length, "answer has", "answers have")} fewer than ${SMALL_GROUP_ROWS} rows: `
        + quoted(tiny.slice(0, 5).map(([v]) => v)),
      why: "The test may refuse to run, because every answer must appear in each round. Merge small groups in "
        + "your file, or remove those rows. If the answer is really an amount, set the kind of answer to a number." });
  } else if (groups[0][1] < SMALL_GROUP_SHARE * rows) {
    out.push({ level: "look", title: `Only ${groups[0][1]} of ${rows} rows have the answer "${groups[0][0]}"`,
      why: "A model can look accurate by never giving that answer. The score used here, macro-F1, counts every "
        + "group equally. Quote it instead of accuracy." });
  }
  return out;
}

/** Problems inside one column's values. */
function columnFindings(column) {
  const out = [];
  const known = present(column.values);
  const blank = 1 - known.length / column.values.length;
  if (blank >= MOSTLY_EMPTY && known.length) {
    out.push({ level: "look", action: "ignore", column: column.name,
      title: `"${column.name}" is ${Math.round(100 * blank)}% empty`,
      why: "Most of its values would be filled in by guesswork. Keep it only if a blank means something." });
  }
  if (column.kind === "number") {
    const stand = STAND_INS.find((v) => {
      const hits = known.filter((x) => x === v).length;
      const others = known.filter((x) => x !== v);
      if (hits < 3 || others.length < 3) return false;
      const low = others.reduce((a, b) => Math.min(a, b));
      const high = others.reduce((a, b) => Math.max(a, b));
      return v > high + (high - low) || v < low - (high - low);
    });
    if (stand !== undefined) {
      out.push({ level: "fix", column: column.name, title: `${stand} in "${column.name}" may mean "missing"`,
        why: "It appears several times, far from every other value. If it stands for missing, clear those cells "
          + "in your file, or the model will treat it as a real amount." });
    }
    return out;
  }
  const texts = known.map(String);
  const odd = texts.filter((v) => !PLAIN_NUMBER.test(v) && !COMMA_NUMBER.test(v));
  if (odd.length && odd.length <= (1 - NUMBER_SHARE) * texts.length) {
    out.push({ level: "fix", column: column.name, title: `"${column.name}" looks like numbers, but is read as text`,
      why: `${several(odd.length, "cell is", "cells are")} not a number, for example `
        + `${quoted([...new Set(odd)].slice(0, 3))}. Correct or clear those cells in your file.` });
  }
  const spellings = new Map();
  new Set(texts).forEach((v) => {
    const key = v.toLowerCase().replace(/\s+/g, " ");
    spellings.set(key, [...(spellings.get(key) || []), v]);
  });
  const mixed = [...spellings.values()].find((list) => list.length > 1);
  if (mixed) {
    out.push({ level: "fix", column: column.name, title: `"${column.name}" spells the same value in different ways`,
      why: `${quoted(mixed)} would be treated as different things. Use one spelling in your file.` });
  }
  return out;
}

/** What to say about one column of dates; orderedBy is the one in use, if any. */
function dateFinding({ name, values }, orderedBy) {
  const read = readDates(values);
  if (!read || read.times.every((t) => t === null)) {
    return { level: "look", column: name, title: `The dates in "${name}" cannot be put in order`,
      why: "They mix day first and month first, or are not real dates. Write them one way, such as 2026-01-31, to test in date order." };
  }
  const [first, last] = dateSpan(read.times);
  const guess = read.assumed ? " Nothing in the column shows whether the day or the month comes first, so the day was assumed." : "";
  if (name === orderedBy) {
    return { level: "look", action: "order", column: name, title: `The test will run in date order, by "${name}"`,
      why: `The rows run from ${first} to ${last}.${guess} The model learns from earlier rows and is tested on later ones.` };
  }
  return { level: "look", action: "order", column: name, title: `The rows have dates: "${name}"`,
    why: "If you want to predict the future, scores here will be optimistic, because rows are mixed at random "
      + "and the model learns from later rows as well as earlier ones. Testing in date order avoids that. "
      + `The dates run from ${first} to ${last}.${guess}` };
}

/**
 * Look through a parsed file for problems.
 * Inputs: file - from parseCsv; uses - {column: "number"|"category"|"ignore"};
 * targetName, task - what is being predicted; dropRepeats - whether copies
 * are being left out; repeats - from repeatedRows, when already worked out;
 * orderedBy - the column of dates the test will follow, or null;
 * groupedBy - the column whose rows will be kept together, or null.
 * Output: findings, the most serious first.
 */
function inspect(file, { uses, targetName, task, dropRepeats = false, repeats = repeatedRows(file.columns),
  orderedBy = null, groupedBy = null }) {
  const target = file.columns.find((c) => c.name === targetName);
  const answered = target.values.map((v, i) => v !== null && !(dropRepeats && repeats[i]));
  const only = (values) => values.filter((_, i) => answered[i]);
  const answers = only(target.values);
  const used = file.columns.filter((c) => c !== target && uses[c.name] !== "ignore")
    .map((c) => ({ name: c.name, kind: uses[c.name], values: only(c.values) }));
  const out = [];

  if (answers.length >= 20) {
    used.forEach((column) => {
      if (answerShare(column, answers, task) < LEAK_SHARE) return;
      out.push({ level: "fix", action: "ignore", column: column.name,
        title: `"${column.name}" almost gives the answer away`,
        why: `On its own it predicts "${targetName}" nearly perfectly. Real data rarely does that. Would you `
          + "know its value before you know the answer? If not, leave it out." });
    });
  }
  out.push(...sizeFindings(answers.length, used, { name: targetName, values: answers }, task));
  out.push(...columnFindings(target).filter((f) => f.action !== "ignore"));
  used.forEach((column) => out.push(...columnFindings(column)));
  out.push(...rowFindings(file, used, { name: targetName, values: answers }, repeats, dropRepeats));

  const twins = new Map();
  used.forEach((column) => {
    const key = JSON.stringify(column.values);
    if (twins.has(key)) {
      out.push({ level: "look", action: "ignore", column: column.name,
        title: `"${column.name}" is a copy of "${twins.get(key)}"`, why: "The second copy adds nothing." });
    } else twins.set(key, column.name);
  });
  file.columns.filter((c) => c !== target && isDate(c)).forEach((c) => out.push(dateFinding(c, orderedBy)));
  groupColumns(file.columns, targetName).filter((c) => c.likely || c.name === groupedBy)
    .forEach((c) => out.push(groupFinding(c, groupedBy)));
  // It is no longer used to predict, but two spellings of one name would still split a group.
  const holder = file.columns.find((c) => c.name === groupedBy && uses[c.name] === "ignore" && c.kind === "category");
  if (holder) out.push(...columnFindings(holder).filter((f) => !f.action));
  const order = { fix: 0, look: 1 };
  return out.sort((a, b) => order[a.level] - order[b.level]);
}
