// static-api.js - answers the analysis API from saved files, so the same
// pages work on free static hosting with no server behind them.
//
// apiCall() in common.js hands over to staticApi() on the public site. The
// saved files are written by tools/build_site.py from the app's own API
// functions. Only "aggregate" is computed here, because its answer depends
// on what the reader picks; browser/tests checks it against the server's.

const saved = {};

/** Fetch and remember one saved JSON file. Raises an Error naming it. */
function loadSaved(name) {
  if (!saved[name]) {
    saved[name] = fetch(`data/${name}.json`).then((response) => {
      if (!response.ok) throw new Error(`Could not load ${name} (HTTP ${response.status}).`);
      return response.json();
    }).catch((err) => { delete saved[name]; throw err; });
  }
  return saved[name];
}

/** A function returning column `name` of run `i`, undoing the word list. */
function runReader(runs) {
  return (name, i) => {
    const column = runs.columns[name];
    const value = column.values[i];
    return column.words && value !== null ? column.words[value] : value;
  };
}

/** Row numbers matching every given filter; empty filters are ignored. */
function matchingRuns(runs, filters) {
  const read = runReader(runs);
  const active = Object.entries(filters).filter(([, value]) => value);
  const rows = [];
  for (let i = 0; i < runs.count; i += 1) {
    if (active.every(([name, value]) => String(read(name, i)) === value)) rows.push(i);
  }
  return rows;
}

function aggregateRuns(runs, dimensions, query) {
  const x = query.get("x") || "scaling";
  const y = query.get("y") || "accuracy_mean";
  const group = query.get("group") || "none";
  if (!runs.columns[x] || !(y in dimensions.higher_is_better)
      || (group !== "none" && !runs.columns[group])) {
    throw new Error("That combination is not in the public record.");
  }
  const read = runReader(runs);
  const cells = new Map();
  matchingRuns(runs, {
    status: "succeeded", config_name: query.get("config_name"),
    task_type: query.get("task_type"), model: query.get("model"),
  }).forEach((i) => {
    const value = read(y, i);
    if (value === null) return;
    const point = { x: String(read(x, i)), series: group === "none" ? "all" : String(read(group, i)) };
    const key = JSON.stringify([point.x, point.series]);
    const cell = cells.get(key) || { ...point, n: 0, sum: 0, low: value, high: value };
    cell.n += 1;
    cell.sum += value;
    cell.low = Math.min(cell.low, value);
    cell.high = Math.max(cell.high, value);
    cells.set(key, cell);
  });
  const compare = (a, b) => a.localeCompare(b, "en", { numeric: true });
  const series = {};
  [...cells.values()]
    .sort((a, b) => compare(a.x, b.x) || compare(a.series, b.series))
    .forEach((cell) => {
      (series[cell.series] = series[cell.series] || []).push({
        x: cell.x, n: cell.n, mean: cell.sum / cell.n, low: cell.low, high: cell.high,
      });
    });
  return {
    x, y, group, series,
    higher_is_better: dimensions.higher_is_better[y],
    empty_reason: cells.size ? "" : `No completed run in this selection recorded ${y}. `
      + "Classification runs record accuracy and F1; regression runs record RMSE.",
  };
}

function runRows(runs, query, limit) {
  const read = runReader(runs);
  const rows = matchingRuns(runs, { config_name: query.get("config_name") });
  const names = Object.keys(runs.columns);
  return {
    total: rows.length,
    rows: rows.slice(0, limit).map((i) =>
      Object.fromEntries(names.map((name) => [name, read(name, i)]))),
  };
}

async function staticApi(path) {
  const url = new URL(path, "https://static.invalid");
  const query = url.searchParams;
  switch (url.pathname.replace("/api/analysis/", "")) {
    case "pulse": {
      const overview = await loadSaved("overview");
      return { exists: true, mtime: overview.record_mtime, total_runs: overview.total_runs, running: false };
    }
    case "overview": return loadSaved("overview");
    case "summary": return loadSaved("summary");
    case "sweeps": return loadSaved("sweeps");
    case "dimensions": return loadSaved("dimensions");
    case "findings": {
      const name = query.get("config_name");
      const known = (await loadSaved("sweeps")).sweeps.some((s) => s.config_name === name);
      if (!known) throw new Error(`There is no experiment called "${name}".`);
      return loadSaved(`findings/${name}`);
    }
    case "aggregate":
      return aggregateRuns(await loadSaved("runs"), await loadSaved("dimensions"), query);
    case "runs": return runRows(await loadSaved("runs"), query, Number(query.get("limit")) || 500);
    case "export": return runRows(await loadSaved("runs"), query, Infinity);
    default: throw new Error("This feature needs the full app, which runs on your own computer.");
  }
}
