// check-worker.js - runs the research engine in the visitor's browser.
//
// A worker keeps the page responsive, and stopping a test is simply ending
// the worker. Everything it loads comes from this site.
//
// Receives {request}. Sends {type: "status" | "progress" | "result" | "error"}.
import { loadPyodide } from "../../runtime/pyodide.mjs";

const SITE = new URL("../../", import.meta.url).href;
let ready = null;

const say = (type, fields) => self.postMessage({ type, ...fields });

async function start() {
  say("status", { text: "Downloading Python and scikit-learn (about 40 MB, first time only)..." });
  const python = await loadPyodide({ indexURL: `${SITE}runtime/` });
  await python.loadPackage(["numpy", "pandas", "scipy", "scikit-learn", "pyyaml"],
    { messageCallback: () => {} });
  say("status", { text: "Starting the research engine..." });
  const engine = await fetch(`${SITE}data/engine.zip`);
  if (!engine.ok) throw new Error(`The engine could not be loaded (HTTP ${engine.status}).`);
  python.unpackArchive(await engine.arrayBuffer(), "zip", { extractDir: "/engine" });
  python.runPython("import sys; sys.path.insert(0, '/engine')\nimport advisor");
  return python;
}

self.onmessage = async (event) => {
  try {
    ready = ready || start();
    const python = await ready;
    python.globals.set("request_json", JSON.stringify(event.data.request));
    python.globals.set("report", (done, total, label) => say("progress", { done, total, label }));
    const answer = JSON.parse(python.runPython(`
import json
try:
    answer = {"result": advisor.run(json.loads(request_json), report)}
except advisor.AdvisorError as exc:
    answer = {"refused": str(exc)}
json.dumps(answer, allow_nan=False)
`));
    if (answer.refused) say("error", { message: answer.refused });
    else say("result", { result: answer.result });
  } catch (err) {
    ready = null;
    const lines = String(err.message || err).trim().split("\n");
    say("error", { message: `The test could not finish: ${lines[lines.length - 1]}` });
  }
};
