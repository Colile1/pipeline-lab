// groups.js - find columns that say which rows belong together, such as
// several visits by one patient.
//
// No page access in this file, so browser/tests can run it directly.

const LEAST_GROUPS = 5;      // as FOLDS in browser/advisor.py: one for each round
const FEW_GROUPS_ASIDE = 30; // below this, one group more or less moves the score a lot
const GROUP_WORDS = new Set(["patient", "subject", "participant", "respondent", "person", "student", "learner", "pupil",
  "teacher", "client", "customer", "user", "household", "family", "farm", "farmer", "school", "clinic", "hospital", "animal",
  "horse", "cow", "plot", "tree", "device", "machine", "vehicle", "store", "company"]);
const ID_WORDS = new Set(["id", "no", "nr", "num", "number", "code", "name", "key", "ref"]);

/** Whether a heading names a person, place or thing: patient, patientId, farm_no, id. */
function namesAGroup(heading) {
  const parts = heading.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z]+/).filter(Boolean);
  const last = parts[parts.length - 1];
  return last === "id" || GROUP_WORDS.has(last) || (ID_WORDS.has(last) && GROUP_WORDS.has(parts[parts.length - 2]));
}

/**
 * Columns whose values repeat, so rows could be kept together by them.
 * Input: file columns and the name of the one being predicted.
 * Output: [{name, groups, rows, likely}]; likely means the heading or the
 * number of different values suggests an ID, so it is worth pointing out.
 */
function groupColumns(columns, targetName) {
  return columns.filter((c) => c.name !== targetName).map((column) => {
    const known = column.values.filter((v) => v !== null);
    const whole = column.kind === "category" || known.every(Number.isInteger);
    const groups = whole ? new Set(known).size : 0; // counting is slow, and measurements cannot group
    const shared = known.length - groups;
    const manyTexts = column.kind === "category" && groups > MAX_CATEGORIES && known.length >= 2 * groups;
    return { name: column.name, groups, rows: known.length, usable: whole && groups >= LEAST_GROUPS && shared > 0,
      likely: !isDate(column) && shared >= 0.05 * known.length && (namesAGroup(column.name) || manyTexts) };
  }).filter((c) => c.usable).map(({ usable, ...rest }) => rest);
}

/** What to say about a column that seems to say which rows belong together. */
function groupFinding({ name, groups, rows }, groupedBy) {
  if (name === groupedBy) {
    return { level: "look", action: "group", column: name, title: `Rows with the same "${name}" will be kept together`,
      why: "The model is tested only on ones it has not met. If you will use it on the same ones again, mix the rows instead." };
  }
  return { level: "look", action: "group", column: name, title: `Some rows may belong together, by "${name}"`,
    why: `It has ${groups.toLocaleString("en-ZA")} different values in ${rows.toLocaleString("en-ZA")} rows. If each value is one person, `
      + "place or thing, a model can score well by recognising it, and then fail on a new one. Keep them together if you want to "
      + "predict for new ones." };
}
