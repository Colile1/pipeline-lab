// dates.js - read a column of dates and put rows in date order.
//
// No page access in this file, so browser/tests can run it directly. The
// downloaded script reads the same dates with pandas, so the rules here
// follow it: two-digit years land within fifty years of today.

const DATE = /^(\d{1,4})[-/.](\d{1,2})[-/.](\d{1,4})(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:[.,]\d+)?\s*([ap]m)?.*)?$/i;

function dateParts(text) {
  const m = DATE.exec(text);
  if (!m) return null;
  const yearFirst = m[1].length === 4;
  // Exactly one end holds the year: 2026-01-31, 31/01/2026 or 31/01/26.
  if (yearFirst ? m[3].length > 2 : m[1].length > 2 || (m[3].length !== 4 && m[3].length !== 2)) return null;
  return { m, yearFirst };
}

/** Whether every known value in a column looks like a date. */
function isDate(column) {
  const known = column.values.filter((v) => v !== null);
  return column.kind === "category" && known.length > 0 && known.every((v) => dateParts(v));
}

/**
 * Read dates written as text.
 * Input: values, null where missing.
 * Output: {times, order, assumed}: milliseconds, or null for a value that is
 * not a real date; order is "year first", "day first" or "month first";
 * assumed is true when nothing in the column settles day against month.
 * null when the column mixes orders, because sorting it would be a guess.
 */
function readDates(values, thisYear = new Date().getFullYear()) {
  const parts = values.map((v) => (v === null ? null : dateParts(v)));
  const known = parts.filter(Boolean);
  if (!known.length) return null;
  const yearFirst = known.filter((p) => p.yearFirst).length;
  if (yearFirst && yearFirst < known.length) return null;
  const over = (i) => !yearFirst && known.some((p) => Number(p.m[i]) > 12);
  const dayFirst = over(1), monthFirst = over(2);
  if (dayFirst && monthFirst) return null;
  const order = yearFirst ? "year first" : monthFirst ? "month first" : "day first";
  const times = parts.map((p) => {
    if (!p) return null;
    const [a, b, c] = [1, 2, 3].map((i) => Number(p.m[i]));
    let [year, month, day] = yearFirst ? [a, b, c] : monthFirst ? [c, a, b] : [c, b, a];
    if (!yearFirst && p.m[3].length === 2) {
      year += Math.floor(thisYear / 100) * 100;
      if (year >= thisYear + 50) year -= 100;
      else if (year < thisYear - 50) year += 100;
    }
    const half = (p.m[7] || "").toLowerCase();
    const hour = half ? (Number(p.m[4]) % 12) + (half === "pm" ? 12 : 0) : Number(p.m[4] || 0);
    const when = new Date(Date.UTC(year, month - 1, day, hour, Number(p.m[5] || 0), Number(p.m[6] || 0)));
    // 31 February would roll over into March.
    return when.getUTCMonth() === month - 1 && when.getUTCDate() === day ? when.getTime() : null;
  });
  return { times, order, assumed: !yearFirst && !dayFirst && !monthFirst };
}

/** Row numbers from oldest to newest, without undated rows. Same dates keep the file's order. */
function dateOrder(times) {
  return times.map((_, i) => i).filter((i) => times[i] !== null).sort((a, b) => times[a] - times[b] || a - b);
}

/** The first and last day of a set of times, for a person to check. */
function dateSpan(times) {
  const known = times.filter((t) => t !== null);
  const day = (t) => new Date(t).toLocaleDateString("en-ZA", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  return [day(known.reduce((a, b) => Math.min(a, b))), day(known.reduce((a, b) => Math.max(a, b)))];
}
