# fetch_runtime.py: download the in-browser Python runtime once, verified.
#
# The site serves Pyodide itself instead of loading it from a CDN, so a
# visitor's browser talks to one origin only and a third party cannot change
# the code. The files are about 40 MB, so they are fetched at build time and
# never committed. Every file is checked against a SHA-256 before use.
from __future__ import annotations

import hashlib
import json
import sys
import urllib.request
from pathlib import Path

VERSION = "314.0.8"
SOURCE = f"https://cdn.jsdelivr.net/pyodide/v{VERSION}/full"
PACKAGES = ("numpy", "pandas", "scipy", "scikit-learn", "pyyaml")
PINS = Path(__file__).with_name("runtime-sha256.json")
DEFAULT_DIR = Path(__file__).resolve().parents[1] / "build" / "runtime"


def _digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _ensure(directory: Path, name: str, expected: str) -> None:
    """Download one file unless a verified copy is already there."""
    target = directory / name
    if target.is_file() and _digest(target.read_bytes()) == expected:
        return
    print(f"downloading {name}", flush=True)
    with urllib.request.urlopen(f"{SOURCE}/{name}", timeout=300) as response:
        data = response.read()
    if _digest(data) != expected:
        raise SystemExit(f"{name}: checksum mismatch, refusing to use it")
    target.write_bytes(data)


def _closure(packages: dict) -> list[str]:
    """The requested packages plus everything they depend on."""
    needed, queue = [], list(PACKAGES)
    while queue:
        name = queue.pop()
        if name not in needed:
            needed.append(name)
            queue.extend(packages[name]["depends"])
    return sorted(needed)


def fetch(directory: Path = DEFAULT_DIR) -> Path:
    """Fill `directory` with the runtime and return it."""
    directory.mkdir(parents=True, exist_ok=True)
    for name, expected in json.loads(PINS.read_text(encoding="utf-8")).items():
        _ensure(directory, name, expected)
    lock = json.loads((directory / "pyodide-lock.json").read_text(encoding="utf-8"))
    for name in _closure(lock["packages"]):
        package = lock["packages"][name]
        _ensure(directory, package["file_name"], package["sha256"])
    return directory


if __name__ == "__main__":
    fetch(Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_DIR)
