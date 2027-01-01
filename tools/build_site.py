# build_site.py: turn Pipeline Lab into a static site that can be hosted free.
#
#   python tools/build_site.py            -> build/site
#   python tools/build_site.py --serve    -> build, then open on port 8010
#
# The pages are the app's own templates and the numbers are the app's own API
# functions, called once here and saved as JSON. Nothing is retyped, so the
# public site cannot disagree with the record it was built from. Pages that
# launch jobs on a server are left out; "Check your data" takes their place
# and runs the engine in the visitor's browser.
from __future__ import annotations

import argparse
import functools
import http.server
import json
import shutil
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
sys.path.insert(0, str(ROOT / "tools"))

from jinja2 import Environment, FileSystemLoader, select_autoescape  # noqa: E402

import fetch_runtime  # noqa: E402
import site_info  # noqa: E402
from app.core import catalogue, evidence, findings  # noqa: E402
from app.engines.lab import REPO_ROOT as ENGINE_ROOT  # noqa: E402

SITE_URL = "https://colile1.github.io/pipeline-lab/"
RECORD_URL = "https://github.com/Colile1/pipeline-lab-engine/blob/master/outputs/lab.db"
PAGES = {
    "home": "index.html", "check": "check.html", "summary": "summary.html",
    "findings": "findings.html", "explorer": "explorer.html",
    "dashboard": "dashboard.html", "guide": "guide.html",
    "about": "about.html", "privacy": "privacy.html", "releases": "releases.html",
    "licences": "licences.html",
}
PROBLEM_URL = "https://github.com/Colile1/pipeline-lab/issues/new?template=problem.yml&version="
SCRIPTS = ("common.js", "analysis-common.js", "static-api.js", "home.js", "csv.js", "xlsx.js", "keep.js", "carry.js", "dates.js", "groups.js", "health.js",
           "describe.js", "understand.js", "report.js", "predict.js", "check.js", "check-worker.js", "summary.js", "findings.js", "explorer.js", "dashboard.js")
# The columns the explorer can plot or list. Machine names, paths and
# configuration text stay out of the public copy.
RUN_COLUMNS = (
    "config_name", "vary", "dataset", "task_type", "model", "encoding", "imputation",
    "scaling", "selection", "tuning", "protocol", "cv_k", "seed", "injected_rate",
    "injected_mechanism", "status", "accuracy_mean", "f1_mean", "rmse_mean",
    "wall_seconds", "cpu_seconds_user", "peak_rss_mb",
)


def write_json(path: Path, value) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, separators=(",", ":"), allow_nan=False),
                    encoding="utf-8")


def render_pages(out: Path, components: list[dict]) -> None:
    """Render each public template with links that work from any folder."""
    releases = site_info.releases()
    templates = Environment(loader=FileSystemLoader(ROOT / "frontend" / "templates"),
                            autoescape=select_autoescape(["html"]))
    templates.globals.update(
        static_site=True, site_url=SITE_URL,
        url_for=lambda _name, path: f"static/{path}",
        page_url=lambda name: PAGES[name],
        releases=releases, release=releases[0], commit=site_info.commit(),
        problem_url=PROBLEM_URL + releases[0]["version"], components=components,
    )
    for page, filename in PAGES.items():
        html = templates.get_template(f"{page}.html").render(active_page=page)
        (out / filename).write_text(html, encoding="utf-8")
    # GitHub shows this one at any wrong address, so its links must be complete.
    missing = templates.get_template("404.html").render(
        url_for=lambda _name, path: f"{SITE_URL}static/{path}",
        page_url=lambda name: SITE_URL + PAGES[name])
    (out / "404.html").write_text(missing, encoding="utf-8")


def compact_runs() -> dict:
    """Every run, one list per column; repeated text is stored once."""
    with catalogue.connect() as connection:
        rows = connection.execute(
            f"select {', '.join(RUN_COLUMNS)} from runs order by started_at desc").fetchall()
    columns = {}
    for name in RUN_COLUMNS:
        values = [row[name] for row in rows]
        if any(isinstance(value, str) for value in values):
            words = sorted({value for value in values if value is not None})
            index = {word: i for i, word in enumerate(words)}
            columns[name] = {"words": words,
                             "values": [None if v is None else index[v] for v in values]}
        else:
            columns[name] = {"values": values}
    return {"count": len(rows), "columns": columns}


def export_data(out: Path) -> None:
    """Save what the read-only API would return."""
    data = out / "data"
    overview = {**catalogue.overview(), "record_path": RECORD_URL}
    sweeps = catalogue.sweeps()
    write_json(data / "overview.json", overview)
    write_json(data / "summary.json", catalogue.research_summary())
    write_json(data / "sweeps.json", {"sweeps": sweeps})
    write_json(data / "dimensions.json", catalogue.dimensions())
    write_json(data / "evidence.json", evidence.build())
    write_json(data / "runs.json", compact_runs())
    if not findings.scipy_available():
        raise SystemExit("scipy is needed to export the findings: pip install -r requirements.txt")
    for sweep in sweeps:
        name = sweep["config_name"]
        write_json(data / "findings" / f"{name}.json", {
            "available": True, "config_name": name, "reason": "",
            "findings": findings.headline(name),
        })


def pack_engine(out: Path) -> None:
    """Zip the research engine and the advisor for the in-browser Python."""
    source = ENGINE_ROOT / "src"
    with zipfile.ZipFile(out / "data" / "engine.zip", "w", zipfile.ZIP_DEFLATED) as archive:
        for path in sorted((source / "piplab").rglob("*.py")):
            archive.write(path, path.relative_to(source).as_posix())
        archive.write(ROOT / "browser" / "advisor.py", "advisor.py")


def build(out: Path, runtime: bool = True) -> Path:
    """Build the whole site into `out`, replacing an earlier build of it."""
    if out.exists():
        if not (out / ".pipeline-lab-site").is_file():
            raise SystemExit(f"{out} exists and was not made by this script; choose another folder")
        shutil.rmtree(out)
    (out / "static" / "js").mkdir(parents=True)
    (out / ".pipeline-lab-site").touch()
    (out / ".nojekyll").touch()  # GitHub Pages must serve the files as they are
    static = ROOT / "frontend" / "static"
    shutil.copytree(static / "css", out / "static" / "css", ignore=shutil.ignore_patterns(".*"))
    shutil.copytree(static / "figures", out / "static" / "figures")
    shutil.copytree(static / "img", out / "static" / "img")
    for script in SCRIPTS:
        shutil.copy2(static / "js" / script, out / "static" / "js" / script)
    shutil.copytree(ROOT / "browser" / "examples", out / "examples",
                    ignore=shutil.ignore_patterns("*.md"))
    packages = fetch_runtime.fetch() if runtime else fetch_runtime.DEFAULT_DIR
    render_pages(out, site_info.write_licences(out / "licences", packages))
    export_data(out)
    pack_engine(out)
    if runtime:
        shutil.copytree(packages, out / "runtime")
    return out


class _Handler(http.server.SimpleHTTPRequestHandler):
    """Local preview with the content types GitHub Pages uses."""

    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      ".js": "text/javascript", ".mjs": "text/javascript",
                      ".wasm": "application/wasm"}

    def log_message(self, *args) -> None:
        pass


def main() -> None:
    parser = argparse.ArgumentParser(description="Build the public Pipeline Lab site")
    parser.add_argument("--out", type=Path, default=ROOT / "build" / "site")
    parser.add_argument("--no-runtime", action="store_true",
                        help="skip the 40 MB browser runtime; 'Check your data' cannot run tests")
    parser.add_argument("--serve", action="store_true", help="serve the result on port 8010")
    args = parser.parse_args()
    if args.out.parent == ROOT / "build":
        args.out.parent.mkdir(exist_ok=True)
        (args.out.parent / ".gitignore").write_text("*\n", encoding="utf-8")
    out = build(args.out, runtime=not args.no_runtime)
    size = sum(p.stat().st_size for p in out.rglob("*") if p.is_file()) / 1e6
    print(f"built {out} ({size:.0f} MB)")
    if args.serve:
        print("open http://127.0.0.1:8010  (Ctrl+C to stop)", flush=True)
        handler = functools.partial(_Handler, directory=str(out))
        http.server.ThreadingHTTPServer(("127.0.0.1", 8010), handler).serve_forever()


if __name__ == "__main__":
    main()
