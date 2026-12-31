# evidence.py: what the run record says about each preparation choice, in a
# shape the public site can compare with a visitor's own dataset.
#
# One entry per (choice, option, model, dataset): how much the score moved
# against that choice's reference. Nothing is averaged here, so the page can
# summarise over all datasets or only those that resemble the visitor's.
from __future__ import annotations

from . import catalogue

# choice, sweep, reference, options left out. Row deletion is left out for
# the reason findings.py gives: it is scored on different rows.
ARMS = (
    ("scaling", "ofat_scaling_v2", "none", ()),
    ("encoding", "ofat_encoding_v2", "onehot", ()),
    ("selection", "ofat_selection_v2", "none", ()),
    ("imputation", "wide_imputation_mcar05_s671", "mean", ("drop_rows",)),
    ("imputation", "wide_imputation_mcar15_s671", "mean", ("drop_rows",)),
    ("imputation", "wide_imputation_mcar30_s671", "mean", ("drop_rows",)),
)
PROFILE = ("n_rows_before_deletion", "n_features_raw", "n_categorical", "class_balance")


def _gain(row: dict, reference: dict) -> float:
    """Improvement over the reference: macro-F1 points, or percent of error removed."""
    if row["task_type"] == "regression":
        return 100.0 * (reference["rmse_mean"] - row["rmse_mean"]) / reference["rmse_mean"]
    return 100.0 * (row["f1_mean"] - reference["f1_mean"])


def _latest(rows: list[dict], choice: str) -> dict[tuple, dict]:
    """Newest succeeded run per (dataset, model, option), as findings.py reads them."""
    newest: dict[tuple, dict] = {}
    for row in rows:  # catalogue.runs returns newest first
        newest.setdefault((row["dataset"], row["model"], row[choice]), row)
    return newest


def build() -> dict:
    """Return {"datasets": {...}, "effects": [...]} from the record."""
    datasets: dict[str, dict] = {}
    effects = []
    for choice, sweep, reference, excluded in ARMS:
        rows = catalogue.runs(config_name=sweep, status="succeeded", limit=2000)["rows"]
        newest = _latest(rows, choice)
        for (dataset, model, option), row in sorted(newest.items()):
            datasets.setdefault(dataset, {"task": row["task_type"],
                                          **{key: row[key] for key in PROFILE}})
            baseline = newest.get((dataset, model, reference))
            if option == reference or option in excluded or baseline is None:
                continue
            if choice == "encoding" and not row["n_categorical"]:
                continue  # nothing to encode, so the option was never tested
            effects.append({
                "choice": choice, "option": option, "model": model, "dataset": dataset,
                "task": row["task_type"], "missing_rate": row["injected_rate"],
                "gain": round(_gain(row, baseline), 4),
            })
    return {"datasets": datasets, "effects": effects}
