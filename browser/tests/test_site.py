# Checks a finished build of the public site. Build it first:
#   python tools/build_site.py --no-runtime
# then run: python -m pytest browser/tests/test_site.py
# Runs under the app's interpreter, because it compares the saved files with
# what the live API answers.
import json
import re
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
SITE = ROOT / "build" / "site"
sys.path.insert(0, str(ROOT / "backend"))

if not (SITE / "index.html").is_file():
    pytest.skip("no build/site yet; run tools/build_site.py", allow_module_level=True)

from app.core import catalogue  # noqa: E402

PAGES = sorted(SITE.glob("*.html"))


@pytest.mark.parametrize("page", PAGES, ids=lambda p: p.name)
def test_every_local_link_and_file_exists(page):
    html = page.read_text(encoding="utf-8")
    for link in re.findall(r'(?:href|src)="([^"]+)"', html):
        if link.startswith(("https://", "#")):
            continue
        assert not link.startswith("/"), f"{link} would break under /pipeline-lab/"
        assert (SITE / re.split(r"[?#]", link)[0]).is_file(), f"{page.name} -> {link}"


def test_nothing_about_the_study_machine_is_published():
    """The record holds a computer name and local paths; the site must not."""
    for path in SITE.rglob("*"):
        if path.suffix in {".html", ".js", ".json", ".css"} and "runtime" not in path.parts:
            text = path.read_text(encoding="utf-8")
            assert not re.search(r"[A-Z]:\\+Users|hostname|machine_fingerprint\"", text), path


def test_the_saved_overview_matches_the_record():
    saved = json.loads((SITE / "data" / "overview.json").read_text(encoding="utf-8"))
    live = catalogue.overview()
    assert {k: saved[k] for k in ("total_runs", "datasets", "sweeps")} == {
        k: live[k] for k in ("total_runs", "datasets", "sweeps")}


@pytest.mark.parametrize("query", [
    {"x": "scaling", "y": "accuracy_mean", "group": "model"},
    {"x": "dataset", "y": "rmse_mean", "group": "scaling", "config_name": "ofat_scaling_v2"},
    {"x": "seed", "y": "wall_seconds", "group": "none", "model": "svm"},
])
def test_charts_drawn_in_the_browser_match_the_server(query):
    """static-api.js re-implements one query; hold it to the original."""
    script = f"""
      import fs from 'node:fs';
      import {{ load }} from {json.dumps((ROOT / 'browser/tests/load.mjs').as_uri())};
      const api = load('static-api.js');
      const read = (n) => JSON.parse(fs.readFileSync({json.dumps((SITE / 'data').as_posix())} + '/' + n + '.json', 'utf8'));
      const out = api.aggregateRuns(read('runs'), read('dimensions'), new URLSearchParams({json.dumps(query)}));
      console.log(JSON.stringify(out.series));
    """
    done = subprocess.run(["node", "--input-type=module", "-e", script],
                          capture_output=True, text=True, timeout=60)
    assert done.returncode == 0, done.stderr

    def flat(series):
        return {(name, p["x"]): (p["n"], pytest.approx(p["mean"]), p["low"], p["high"])
                for name, points in series.items() for p in points}

    assert flat(json.loads(done.stdout)) == flat(catalogue.aggregate(**query)["series"])


def test_evidence_has_every_choice_and_no_row_deletion():
    evidence = json.loads((SITE / "data" / "evidence.json").read_text(encoding="utf-8"))
    effects = evidence["effects"]
    assert {e["choice"] for e in effects} == {"scaling", "encoding", "selection", "imputation"}
    assert not any(e["option"] == "drop_rows" for e in effects)
    # Spot check against the record: SVM, standard scaling, one dataset.
    row = next(e for e in effects if e["choice"] == "scaling" and e["option"] == "standard"
               and e["model"] == "svm" and e["dataset"] == "wine")
    with catalogue.connect() as c:
        scores = dict(c.execute("select scaling, f1_mean from runs where config_name = "
                                "'ofat_scaling_v2' and model = 'svm' and dataset = 'wine'").fetchall())
    assert row["gain"] == pytest.approx(100 * (scores["standard"] - scores["none"]), abs=1e-3)
