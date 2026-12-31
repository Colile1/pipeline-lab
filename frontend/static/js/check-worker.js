// check-worker.js - runs the research engine in the visitor's browser.
//
// A worker keeps the page responsive, and stopping a test is simply ending
// the worker. Everything it loads comes from this site.
//
// Receives {request} for a test, or {predict} after one. Sends {type: "status" |
// "progress" | "result" | "error"}, and "predictions" in reply to {predict}.
import { loadPyodide } from "../../runtime/pyodide.mjs";

const SITE = new URL("../../", import.meta.url).href;
// Listed with everything they depend on, so a missing part is noticed.
const PACKAGES = ["numpy", "pandas", "scipy", "scikit-learn", "pyyaml",
  "python-dateutil", "pytz", "joblib", "threadpoolctl", "six"];
const INTERRUPTED = "The download was interrupted. Check your internet connection, then run the test "
  + "again. Parts that already arrived are usually kept.";
let ready = null;

const say = (type, fields) => self.postMessage({ type, ...fields });

/** Load the packages; Pyodide reports a failed download without throwing. */
async function loadPackages(python) {
  const quiet = { messageCallback: () => {}, errorCallback: () => {} };
  const missing = () => PACKAGES.filter((name) => !(name in python.loadedPackages));
  for (let attempt = 0; attempt < 2 && missing().length; attempt += 1) {
    try {
      await python.loadPackage(missing(), quiet);
    } catch (err) {
      console.warn(`Package download failed: ${err.message || err}`);
    }
  }
  if (missing().length) throw new Error(INTERRUPTED);
}

async function download() {
  say("status", { text: "Downloading Python and scikit-learn (about 40 MB, first time only)..." });
  const python = await loadPyodide({ indexURL: `${SITE}runtime/` });
  await loadPackages(python);
  say("status", { text: "Starting the research engine..." });
  const engine = await fetch(`${SITE}data/engine.zip`);
  if (!engine.ok) throw new Error(`The engine could not be loaded (HTTP ${engine.status}).`);
  python.unpackArchive(await engine.arrayBuffer(), "zip", { extractDir: "/engine" });
  return python;
}

async function start() {
  let python;
  try {
    python = await download();
  } catch (err) {
    console.warn(`Start failed: ${err.message || err}`);
    throw new Error(INTERRUPTED);
  }
  python.runPython("import sys; sys.path.insert(0, '/engine')\nimport advisor");
  return python;
}

async function predict(request) {
  try {
    const python = await ready;
    python.globals.set("request_json", JSON.stringify(request));
    const answer = JSON.parse(python.runPython(`
import json
try:
    answer = {"answer": advisor.predict(json.loads(request_json))}
except advisor.AdvisorError as exc:
    answer = {"message": str(exc)}
json.dumps(answer, allow_nan=False)
`));
    say("predictions", answer);
  } catch (err) {
    const lines = String(err.message || err).trim().split("\n");
    say("predictions", { message: `The rows could not be predicted: ${lines[lines.length - 1]}` });
  }
}

self.onmessage = async (event) => {
  if (event.data.predict) { await predict(event.data.predict); return; }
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
    const reason = lines[lines.length - 1];
    say("error", { message: reason === INTERRUPTED ? reason : `The test could not finish: ${reason}` });
  }
};
