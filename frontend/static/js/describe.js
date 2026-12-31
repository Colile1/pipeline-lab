// describe.js - the "Table 1" of a dataset: one summary line per column.
//
// No page access in this file, so browser/tests can run it directly.

const TOP_VALUES = 5;

/** The value a share `q` of the way through sorted numbers, as pandas does it. */
function quantile(ordered, q) {
  const at = (ordered.length - 1) * q;
  const low = Math.floor(at);
  return ordered[low] + (at - low) * ((ordered[low + 1] ?? ordered[low]) - ordered[low]);
}

/**
 * Summarise columns.
 * Inputs: columns - [{name, kind, values}], null for a missing cell.
 * Output: {numbers, categories}: numbers has count, missing, mean, sd, min,
 * quartiles and max; categories has count, missing, distinct and the most
 * common values with how many rows hold them.
 */
function describeData(columns) {
  const numbers = [], categories = [];
  columns.forEach(({ name, kind, values }) => {
    const known = values.filter((v) => v !== null);
    const base = { name, count: known.length, missing: values.length - known.length };
    if (kind === "number") {
      const ordered = [...known].sort((a, b) => a - b);
      const mean = known.reduce((s, v) => s + v, 0) / known.length;
      const sd = known.length > 1
        ? Math.sqrt(known.reduce((s, v) => s + (v - mean) ** 2, 0) / (known.length - 1)) : null;
      numbers.push({ ...base, mean: known.length ? mean : null, sd,
        ...Object.fromEntries([["min", 0], ["q1", 0.25], ["median", 0.5], ["q3", 0.75], ["max", 1]]
          .map(([key, q]) => [key, known.length ? quantile(ordered, q) : null])) });
    } else {
      const counts = new Map();
      known.forEach((v) => counts.set(String(v), (counts.get(String(v)) || 0) + 1));
      const top = [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
      categories.push({ ...base, distinct: counts.size, top: top.slice(0, TOP_VALUES) });
    }
  });
  return { numbers, categories };
}

/** Up to four meaningful figures, without the noise of long decimals. */
function tidy(value) {
  if (value === null || !Number.isFinite(value)) return "-";
  return Number.isInteger(value) && Math.abs(value) < 1e9 ? String(value) : String(Number(value.toPrecision(4)));
}

/** The summary as rows ready for a table: [numbers, categories]. */
function summaryRows({ numbers, categories }) {
  const share = (n, count) => (count ? `${((100 * n) / count).toFixed(1)}%` : "-");
  return [
    numbers.map((c) => ({ Column: c.name, Rows: c.count, Missing: c.missing, Mean: tidy(c.mean), "Standard deviation": tidy(c.sd),
      Smallest: tidy(c.min), "Lower quarter": tidy(c.q1), Middle: tidy(c.median), "Upper quarter": tidy(c.q3), Largest: tidy(c.max) })),
    categories.map((c) => ({ Column: c.name, Rows: c.count, Missing: c.missing, "Different values": c.distinct,
      "Most common": c.top.map(([v, n]) => `${v} (${n}, ${share(n, c.count)})`).join("; ")
        + (c.distinct > c.top.length ? `; and ${c.distinct - c.top.length} more` : "") })),
  ];
}
