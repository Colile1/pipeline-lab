# site_info.py: what the public site says about itself.
#
# The version comes from frontend/releases.json and the licence list from the
# packages that are really shipped, so neither can be forgotten by hand.
from __future__ import annotations

import json
import re
import subprocess
import zipfile
from email.parser import HeaderParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RELEASES = ROOT / "frontend" / "releases.json"
# The parts of the runtime that are not packages. Their licence texts are kept
# in browser/licences; replace them when fetch_runtime.VERSION changes.
RUNTIME_PARTS = (
    {"name": "Pyodide", "version": "314.0.8", "licence": "Mozilla Public License 2.0",
     "file": "pyodide.txt", "source": "https://github.com/pyodide/pyodide/tree/314.0.8"},
    {"name": "Python", "version": "3.14.2", "licence": "Python Software Foundation License",
     "file": "python.txt", "source": "https://github.com/python/cpython/tree/v3.14.2"},
    {"name": "Emscripten", "version": "5.0.3", "licence": "MIT or NCSA",
     "file": "emscripten.txt", "source": "https://github.com/emscripten-core/emscripten/tree/5.0.3"},
)
LICENCE_FILE = re.compile(r"(^|/)[^/]*(licen[sc]e|copying|notice)[^/]*$", re.IGNORECASE)


def releases() -> list[dict]:
    """Every release, newest first."""
    return json.loads(RELEASES.read_text(encoding="utf-8"))


def commit() -> dict:
    """The commit the site is built from, as {"id", "date"}."""
    done = subprocess.run(["git", "log", "-1", "--format=%h %cs"], cwd=ROOT,
                          capture_output=True, text=True, check=True)
    short, date = done.stdout.split()
    return {"id": short, "date": date}


def _licence_name(metadata) -> str:
    """The licence as the package states it, in whichever field it uses."""
    if metadata["License-Expression"]:
        return metadata["License-Expression"]
    named = [line.rsplit(" :: ", 1)[-1] for line in metadata.get_all("Classifier", [])
             if line.startswith("License :: ") and line != "License :: OSI Approved"]
    return " or ".join(named) or metadata["License"].splitlines()[0]


def packages(folder: Path) -> list[dict]:
    """Read the name, licence and licence texts out of every package in `folder`."""
    found = []
    for wheel in sorted(folder.glob("*.whl")):
        with zipfile.ZipFile(wheel) as archive:
            names = archive.namelist()
            about = next(n for n in names if n.endswith(".dist-info/METADATA"))
            metadata = HeaderParser().parsestr(archive.read(about).decode("utf-8"))
            texts = [f"===== {name} =====\n\n{archive.read(name).decode('utf-8', 'replace').strip()}"
                     for name in names if LICENCE_FILE.search(name) and not name.endswith(".py")]
        name = metadata["Name"]
        found.append({"name": name, "version": metadata["Version"],
                      "licence": _licence_name(metadata), "file": f"{name.lower()}.txt",
                      "source": f"https://pypi.org/project/{name}/{metadata['Version']}/",
                      "text": "\n\n\n".join(texts)})
    return found


def write_licences(out: Path, runtime: Path) -> list[dict]:
    """Save one licence file per component in `out` and return the list."""
    out.mkdir(parents=True, exist_ok=True)
    for part in RUNTIME_PARTS:
        text = (ROOT / "browser" / "licences" / part["file"]).read_text(encoding="utf-8")
        (out / part["file"]).write_text(text, encoding="utf-8")
    shipped = packages(runtime)
    for package in shipped:
        (out / package["file"]).write_text(package.pop("text") + "\n", encoding="utf-8")
    return [*RUNTIME_PARTS, *shipped]
