# advisor.py: test preparation choices on ONE dataset and recommend a pipeline.
#
# This file runs in two places: inside a visitor's browser (Pyodide, started
# by frontend/static/js/check-worker.js) and in ordinary Python, where
# browser/tests exercises it. Scores come from the research engine's
# evaluate(), so the public tool and the study measure things the same way,
# with every transform fitted inside the training folds. Two kinds of test the
# study never needed are the exception: rows in date order, and rows that
# belong together. _score_on() uses the engine's own pipeline and metrics on
# folds that never look ahead, or never split a group.
#
# How a recommendation is reached:
#   1. A fifth of the rows is set aside and not looked at again until step 5.
#   2. Each model is scored with plain preparation.
#   3. One choice is changed at a time, on the same folds.
#   4. A change is kept only if it is better in nearly every fold and by more
#      than the fold-to-fold noise. Otherwise the plain option stays.
#   5. The winner is scored once on the rows set aside in step 1. Trying many
#      options and quoting the best one is optimistic; this number is not.
from __future__ import annotations

import math
import warnings

import numpy as np
import pandas as pd
import sklearn
from sklearn.model_selection import (
    GroupKFold,
    StratifiedGroupKFold,
    TimeSeriesSplit,
    train_test_split,
)

from piplab.components import encoding
from piplab.evaluation.metrics import metrics_for
from piplab.evaluation.protocols import evaluate, make_splitter
from piplab.pipelines.compose import build_pipeline, column_roles, selected_feature_counts

SEED = 671
FOLDS = 5
MAX_ROWS = 2000
HOLDOUT_SHARE = 0.2
HOLDOUT_MIN_ROWS = 150
MIN_ROWS = 40
# Fewer groups than this and setting a fifth of them aside leaves too few to test with.
HOLDOUT_MIN_GROUPS = 10
SELECTION_MIN_FEATURES = 4
# A change must win in at least this share of the folds to be kept.
WIN_SHARE = 0.8
MAX_CLASSES_SHOWN = 12
MAX_POINTS_SHOWN = 300
SCRAMBLES = 10
RANDOM_GUESSES = 20
# How many standard errors better than guessing a model must be, with and
# without rows set aside. Chosen in browser/tests/guess_rule_choose.py. Numbers
# need no more than compare_folds() asks: a model that learned nothing seldom
# beats the average, while random guessing scores well on macro-F1.
CLEAR_GAIN, CLEAR_GAIN_ALONE = 2.5, 4

# Mean imputation is the reference, not the study's row deletion: deleting
# rows scores a method on a different, easier set of rows, which is the
# artefact the study found and withdrew.
PLAIN = {"encoding": "onehot", "imputation": "mean", "scaling": "none",
         "selection": "none", "tuning": "none"}
MODELS = ("logreg", "svm", "random_forest", "gradient_boosting")
PRIMARY = {"classification": "f1", "regression": "rmse"}


# The rows and recommendation of the last test, for predict().
_LAST: dict = {}


class AdvisorError(ValueError):
    """The dataset cannot be tested; the message is written for the visitor."""


def _use_browser_compatible_target_encoder() -> None:
    """Let target encoding run on scikit-learn older than 1.9.

    The engine passes a seeded splitter as TargetEncoder(cv=...), which 1.9
    introduced. Browser builds can lag behind, and older versions take the
    same settings as cv, shuffle and random_state.
    """
    major, minor = (int(part) for part in sklearn.__version__.split(".")[:2])
    if (major, minor) >= (1, 9):
        return
    from sklearn.preprocessing import TargetEncoder

    def build(seed: int, task: str):
        return TargetEncoder(cv=encoding.TARGET_ENCODER_CV, shuffle=True, random_state=seed)

    encoding.ENCODERS["target"] = build


_use_browser_compatible_target_encoder()


def build_frame(columns: list[dict]) -> pd.DataFrame:
    """Turn the page's parsed columns into a frame.

    Inputs: columns - [{"name", "kind": "number"|"category", "values"}],
    where a missing cell is None.
    Output: numeric columns as float, category columns as object.
    """
    data = {}
    for column in columns:
        values = column["values"]
        if column["kind"] == "number":
            data[column["name"]] = pd.Series(
                [np.nan if v is None else v for v in values], dtype=float)
        else:
            data[column["name"]] = pd.Series(
                [np.nan if v is None else str(v) for v in values], dtype=object)
    return pd.DataFrame(data)


def candidate_changes(X: pd.DataFrame, include_selection: bool) -> dict[str, list[str]]:
    """List the alternatives worth testing on this dataset.

    A choice that cannot matter is left out: there is nothing to impute
    without gaps and nothing to encode without categories.
    """
    roles = column_roles(X)
    changes: dict[str, list[str]] = {}
    if roles.numeric:
        changes["scaling"] = ["standard", "minmax", "robust"]
        if X[roles.numeric].isna().to_numpy().any():
            changes["imputation"] = ["median", "knn"]
    if roles.categorical:
        changes["encoding"] = ["ordinal", "target"]
    if include_selection and X.shape[1] >= SELECTION_MIN_FEATURES:
        changes["selection"] = ["mutual_info", "rfe"]
    return changes


def compare_folds(plain: list[float], changed: list[float], higher_is_better: bool) -> dict:
    """Compare two options scored on the same folds.

    Output: the mean gain (positive means better), its standard error, how
    many folds improved, and whether the change clears the bar to be kept.
    This is a rule for choosing, not a significance test: folds of one
    dataset overlap, so no p-value is claimed.
    """
    differences = np.asarray(changed, dtype=float) - np.asarray(plain, dtype=float)
    if not higher_is_better:
        differences = -differences
    folds = len(differences)
    gain = float(differences.mean())
    error = float(differences.std(ddof=1) / math.sqrt(folds)) if folds > 1 else 0.0
    wins = int((differences > 0).sum())
    return {
        "gain": gain, "standard_error": error, "wins": wins, "folds": folds,
        "identical": bool(np.all(differences == 0)),
        "kept": bool(gain > error and wins >= math.ceil(WIN_SHARE * folds)),
    }


def run(request: dict, on_progress=None) -> dict:
    """Test the preparation choices and recommend a pipeline.

    Inputs: request - {"columns", "target": {"name", "values"}, "task",
    "models", "include_selection", "csv": {"filename", "delimiter",
    "decimal"}, "ordered", "groups"}; ordered means the rows arrive oldest
    first and must be tested on later rows only; groups holds one value per
    row, and rows that share it are never on both sides of a split;
    on_progress - called with (done, total, label).
    Output: a JSON-ready dict; see the keys built at the end.
    Raises: AdvisorError with a reason the page can show as it is.
    """
    task = request["task"]
    if task not in PRIMARY:
        raise AdvisorError(f"Unknown task '{task}'.")
    models = [m for m in MODELS if m in request["models"]]
    if not models:
        raise AdvisorError("Pick at least one model to test.")
    if not request["columns"]:
        raise AdvisorError("Every column is set to ignore, so there is nothing to learn from.")

    X = build_frame(request["columns"])
    y = _target(request["target"]["values"], task)
    rows_supplied = len(X)
    ordered = bool(request.get("ordered"))
    groups = pd.Series(request["groups"]) if request.get("groups") else None
    if ordered and groups is not None:
        raise AdvisorError("Test in date order or keep rows together, not both at once.")
    X, y, groups = _sample(X, y, task, ordered, groups)
    dev, hold = _set_aside(X, y, task, ordered, groups)
    X_dev, y_dev = X.loc[dev].reset_index(drop=True), y.loc[dev].reset_index(drop=True)
    X_hold = y_hold = None
    if hold is not None:
        X_hold, y_hold = X.loc[hold].reset_index(drop=True), y.loc[hold].reset_index(drop=True)
    # A column can lose its last value to the split; it cannot be learned from.
    empty = [c for c in X_dev.columns if X_dev[c].isna().all()]
    if empty:
        X_dev = X_dev.drop(columns=empty)
        X_hold = X_hold.drop(columns=empty) if X_hold is not None else None
    if X_dev.shape[1] == 0:
        raise AdvisorError("No column has any values left to learn from.")
    _check_rows(X_dev, y_dev, task)
    dev_groups = None if groups is None else groups.loc[dev].reset_index(drop=True)
    splits = _own_splits(X_dev, y_dev, task, ordered, dev_groups)

    metric = PRIMARY[task]
    higher = metric != "rmse"
    changes = candidate_changes(X_dev, bool(request.get("include_selection")))
    tests_per_model = 1 + sum(len(levels) for levels in changes.values()) + 1
    total = len(models) * tests_per_model + 1  # the last one is column_importance
    state = {"done": 0}

    def step(label: str) -> None:
        state["done"] += 1
        if on_progress is not None:
            on_progress(min(state["done"], total), total, label)

    results = [_test_model(X_dev, y_dev, task, m, changes, metric, higher, step, splits)
               for m in models]
    scored = [r for r in results if r["error"] is None]
    if not scored:
        raise AdvisorError("No model could be scored on this data: " + results[0]["error"])
    best = (max if higher else min)(scored, key=lambda r: r["final"]["mean"])

    final = _fit(X_dev, y_dev, task, best["model"], best["final"]["levels"])
    _LAST.clear()
    _LAST.update(X=X.drop(columns=empty), y=y, task=task, model=best["model"],
                 levels=best["final"]["levels"])
    counts = selected_feature_counts(final)
    guess_kind, guesses = _guess_folds(X_dev, y_dev, task, metric, higher, splits)
    holdout = _score_holdout(X_dev, y_dev, X_hold, y_hold, task, best, metric, final, guess_kind)
    # Numbers in date order or in groups were not measured, so they keep the strict rule.
    evidence = _evidence(guesses, best["final"]["scores"], holdout, higher,
                         plain_numbers=task == "regression" and splits is None)
    importance = column_importance(final, X_hold, y_hold, task, metric, higher)
    step(f"{best['model']}: which columns matter")
    return {
        "task": task,
        "metric": metric,
        "higher_is_better": higher,
        "folds": FOLDS,
        "ordered": ordered,
        "groups": None if groups is None else {
            "tested": int(dev_groups.nunique()),
            "set_aside": 0 if hold is None else int(groups.loc[hold].nunique())},
        "rows_supplied": rows_supplied,
        "rows_used": len(X),
        "rows_tested": len(X_dev),
        "columns_dropped": empty,
        "changes": changes,
        "guess": float(np.mean(guesses)),
        "guess_kind": guess_kind,
        "evidence": evidence,
        "beats_guess": evidence == "clear",
        "models": results,
        "best_model": best["model"],
        "holdout": holdout,
        "importance": importance,
        "code": pipeline_code(
            levels=best["final"]["levels"], model=best["model"], task=task,
            X=X_dev, target=request["target"]["name"],
            n_selected=counts["n_features_selected"], csv=request.get("csv") or {},
        ),
        "versions": {"scikit-learn": sklearn.__version__, "pandas": pd.__version__,
                     "numpy": np.__version__},
    }


def predict(request: dict) -> dict:
    """Predict new rows with the pipeline the last test recommended.

    The pipeline is fitted again on every row of the last test, those set
    aside included: they have done their work once the score is known.
    Inputs: request - {"columns"} as for run(), holding the same features.
    Output: {"predictions", "unfamiliar": {"rows", "columns"}}, where an
    unfamiliar row holds a value outside what the model learned from.
    Raises: AdvisorError when no test has been run.
    """
    if not _LAST:
        raise AdvisorError("Run the test first, so there is a model to predict with.")
    if "fitted" not in _LAST:
        _LAST["fitted"] = _fit(*(_LAST[k] for k in ("X", "y", "task", "model", "levels")))
    known = _LAST["X"]
    new = build_frame(request["columns"])[list(known.columns)]
    roles = column_roles(known)
    odd = pd.DataFrame({
        c: (new[c].lt(known[c].min()) | new[c].gt(known[c].max())) if c in roles.numeric
        else (new[c].notna() & ~new[c].isin(known[c].dropna().unique()))
        for c in known.columns})
    columns = [{"name": c, "kind": "number" if c in roles.numeric else "category",
                "rows": int(odd[c].sum())} for c in known.columns if odd[c].any()]
    answers = _LAST["fitted"].predict(new)
    return {
        "predictions": [str(a) if _LAST["task"] == "classification" else float(f"{a:.6g}")
                        for a in answers],
        "unfamiliar": {"rows": int(odd.any(axis=1).sum()),
                       "columns": sorted(columns, key=lambda c: -c["rows"])},
    }


def _target(values: list, task: str) -> pd.Series:
    """Build the target; classes are compared as text, numbers as floats."""
    if task == "classification":
        return pd.Series([str(v) for v in values], dtype=object)
    try:
        return pd.Series(values, dtype=float)
    except (TypeError, ValueError) as exc:
        raise AdvisorError(
            "The column to predict is not numeric, so it can only be treated as categories."
        ) from exc


def _sample(X: pd.DataFrame, y: pd.Series, task: str,
            ordered: bool = False, groups: pd.Series | None = None):
    """Cap the rows so a browser tab stays responsive; the page says so.

    Output: (X, y, groups) for the rows kept.
    """
    if len(X) <= MAX_ROWS:
        return X, y, groups
    if ordered:  # the most recent rows say most about the next ones
        kept = X.index[-MAX_ROWS:]
    else:
        kept, _ = _split(X, y, task, train_size=MAX_ROWS)
    return tuple(None if part is None else part.loc[kept].reset_index(drop=True)
                 for part in (X, y, groups))


def _split(X, y, task, **size):
    """Seeded row split, stratified when every class can be on both sides."""
    stratify = y if task == "classification" and y.value_counts().min() >= 2 else None
    try:
        return train_test_split(X.index, random_state=SEED, stratify=stratify, **size)
    except ValueError:  # more classes than places on one side
        return train_test_split(X.index, random_state=SEED, **size)


def _set_aside(X, y, task, ordered=False, groups=None):
    """Choose the fifth of the rows to hold back, when there are enough to spare.

    In date order it is the latest fifth; with groups it is whole groups
    that come nearest to a fifth.
    Output: (rows to test with, rows held back or None), as index labels.
    """
    if len(X) < HOLDOUT_MIN_ROWS:
        return X.index, None
    if ordered:
        cut = len(X) - math.ceil(HOLDOUT_SHARE * len(X))
        return X.index[:cut], X.index[cut:]
    if groups is None:
        return _split(X, y, task, test_size=HOLDOUT_SHARE)
    if groups.nunique() < HOLDOUT_MIN_GROUPS:
        return X.index, None
    # With one label for every row this splitter only evens out the sizes.
    labels = y if task == "classification" else np.zeros(len(y), dtype=int)
    parts = StratifiedGroupKFold(round(1 / HOLDOUT_SHARE), shuffle=True, random_state=SEED)
    with warnings.catch_warnings():  # rare classes are refused later, with a reason
        warnings.simplefilter("ignore")
        dev, hold = min(parts.split(X, labels, groups),
                        key=lambda part: abs(len(part[1]) - HOLDOUT_SHARE * len(X)))
    return X.index[dev], X.index[hold]


def _check_rows(X, y, task) -> None:
    """Refuse data too small to give an honest score, and say why."""
    if len(X) < MIN_ROWS:
        raise AdvisorError(
            f"Only {len(X)} rows have a value to predict. At least {MIN_ROWS} are needed "
            "before a score means anything.")
    if y.nunique() < 2:
        raise AdvisorError("The column to predict has only one distinct value.")
    if task == "classification":
        counts = y.value_counts()
        if counts.min() < FOLDS:
            raise AdvisorError(
                f"The group '{counts.idxmin()}' has only {counts.min()} rows after some were "
                f"set aside. Each group needs at least {FOLDS}, one for every round of "
                "testing. Merge or remove the rare groups and try again.")


def _own_splits(X, y, task, ordered=False, groups=None) -> list | None:
    """The folds for rows that must not be mixed freely.

    Output: [(rows to learn from, rows to test on)] as positions, or None
    when the engine's own shuffled folds are right.
    Raises: AdvisorError when such folds could not give an honest score.
    """
    if ordered:  # learn from the past, test on what came next
        splits = list(TimeSeriesSplit(n_splits=FOLDS).split(X))
        if y.iloc[splits[0][0]].nunique() < 2 and task == "classification":
            raise AdvisorError(
                "The earliest rows all have the same answer, so there is nothing to learn from "
                "at the start. Test with the rows mixed at random, or start the file later.")
        return splits
    if groups is None:
        return None
    if groups.nunique() < FOLDS:
        raise AdvisorError(
            f"There are only {groups.nunique()} groups to keep together. At least {FOLDS} are "
            "needed, one for every round of testing.")
    if task == "regression":
        return list(GroupKFold(n_splits=FOLDS).split(X, y, groups))
    holders = groups.groupby(y.to_numpy()).nunique()
    if holders.min() < 2:
        raise AdvisorError(
            f"The answer '{holders.idxmin()}' is found in only one group after some were set "
            "aside. When that group is being tested there is nothing to learn the answer from. "
            "Test with the rows mixed at random, or merge that answer with another.")
    parts = StratifiedGroupKFold(n_splits=FOLDS, shuffle=True, random_state=SEED)
    splits = list(parts.split(X, y, groups))
    if any(len(test) == 0 or y.iloc[learn].nunique() < 2 for learn, test in splits):
        raise AdvisorError(
            "The groups are too uneven to test fairly: without the largest one, too little is "
            "left to learn from.")
    return splits


def _score_on(splits, X, y, task, model, levels) -> dict[str, list[float]]:
    """evaluate() on folds chosen here: same pipeline, same metrics."""
    scorers = metrics_for(task)
    per_fold: dict[str, list[float]] = {name: [] for name in scorers}
    for learn, test in splits:
        known = X.iloc[learn]
        # A column can be empty in one fold, such as one recorded only later on.
        known = known.loc[:, known.notna().any()]
        fitted = _fit(known, y.iloc[learn], task, model, levels, quiet=False)
        predicted = fitted.predict(X.iloc[test][known.columns])
        for name, scorer in scorers.items():
            per_fold[name].append(scorer(y.iloc[test], predicted))
    return per_fold


def _score(X, y, task, model, levels, splits=None) -> tuple[dict, list[str]]:
    """Score one configuration. Output: (scores per fold, notes for the reader)."""
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        if splits is not None:
            per_fold = _score_on(splits, X, y, task, model, levels)
        else:
            per_fold = evaluate(X=X, y=y, task=task, levels=levels, model=model,
                                seed=SEED, protocol="kfold", cv_k=FOLDS).per_fold
    notes = []
    if any("converge" in str(w.message).lower() for w in caught):
        notes.append("did not finish converging")
    return per_fold, notes


def _test_model(X, y, task, model, changes, metric, higher, step, splits=None) -> dict:
    """Score plain preparation, each single change, then the kept ones together."""
    out = {"model": model, "error": None, "plain": None, "tests": [], "final": None}
    try:
        per_fold, notes = _score(X, y, task, model, PLAIN, splits)
    except Exception as exc:  # one model failing must not lose the others
        out["error"] = f"{type(exc).__name__}: {exc}"
        step(f"{model}: failed")
        return out
    plain = per_fold[metric]
    out["plain"] = {"mean": float(np.mean(plain)), "sd": float(np.std(plain, ddof=1)),
                    "all_metrics": {k: float(np.mean(v)) for k, v in per_fold.items()},
                    "notes": notes}
    step(f"{model}: plain preparation")

    kept: dict[str, dict] = {}
    for component, levels in changes.items():
        for level in levels:
            test = {"component": component, "level": level, "error": None}
            try:
                folds, notes = _score(X, y, task, model, {**PLAIN, component: level}, splits)
                test.update(compare_folds(plain, folds[metric], higher),
                            mean=float(np.mean(folds[metric])), notes=notes,
                            scores=folds[metric])
                if test["kept"] and test["gain"] > kept.get(component, {"gain": 0.0})["gain"]:
                    kept[component] = test
            except Exception as exc:
                test["error"] = f"{type(exc).__name__}: {exc}"
            out["tests"].append(test)
            step(f"{model}: {component} {level}")

    out["final"] = _combine(X, y, task, model, metric, higher, plain, kept, splits)
    step(f"{model}: kept changes together")
    for test in out["tests"]:
        test.pop("scores", None)
    return out


def _combine(X, y, task, model, metric, higher, plain, kept, splits) -> dict:
    """Decide the final preparation for one model.

    Changes that each helped alone may not help together, so the
    combination is scored too and used only if it beats the best single one.
    """
    if not kept:
        return {"levels": dict(PLAIN), "kept": [], "scores": plain, "mean": float(np.mean(plain)),
                "sd": float(np.std(plain, ddof=1))}
    single = max(kept.values(), key=lambda t: t["gain"])
    chosen, scores = {single["component"]: single["level"]}, single["scores"]
    if len(kept) > 1:
        together = {component: test["level"] for component, test in kept.items()}
        folds, _ = _score(X, y, task, model, {**PLAIN, **together}, splits)
        if compare_folds(scores, folds[metric], higher)["gain"] > 0:
            chosen, scores = together, folds[metric]
    return {"levels": {**PLAIN, **chosen},
            "kept": [{"component": c, "level": v} for c, v in chosen.items()], "scores": scores,
            "mean": float(np.mean(scores)), "sd": float(np.std(scores, ddof=1))}


def _fit(X, y, task, model, levels, quiet=True):
    """Fit one pipeline on the rows given. quiet hides scikit-learn's warnings."""
    pipeline = build_pipeline(levels=levels, model=model, roles=column_roles(X),
                              task=task, seed=SEED)
    if not quiet:
        return pipeline.fit(X, y)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        return pipeline.fit(X, y)


def _guess_score(y_learn, y_test, task, metric, kind) -> float:
    """Score of answering without looking at any column.

    kind "same" always gives the average or the most common class. kind
    "random" draws classes in their usual proportions, which macro-F1 rates
    higher than one constant answer; it is averaged over many draws.
    """
    score = metrics_for(task)[metric]
    rows = len(y_test)
    if kind == "same":
        guess = float(np.mean(y_learn)) if task == "regression" else y_learn.mode().iloc[0]
        return score(y_test, np.full(rows, guess, dtype=float if task == "regression" else object))
    rng = np.random.default_rng(SEED)
    pool = y_learn.to_numpy()
    return float(np.mean([score(y_test, rng.choice(pool, rows)) for _ in range(RANDOM_GUESSES)]))


def _guess_folds(X, y, task, metric, higher, splits) -> tuple[str, list[float]]:
    """The better way of guessing, scored on the folds the models had.

    Output: (kind, score per fold). This is the floor a model must beat.
    """
    if splits is None:
        splits = list(make_splitter(task, "kfold", n_splits=FOLDS, seed=SEED).split(X, y))
    kinds = ("same", "random") if task == "classification" else ("same",)
    scores = {kind: [_guess_score(y.iloc[learn], y.iloc[test], task, metric, kind)
                     for learn, test in splits] for kind in kinds}
    kind = (max if higher else min)(scores, key=lambda k: np.mean(scores[k]))
    return kind, scores[kind]


def _evidence(guesses, scores, holdout, higher, plain_numbers=False) -> str:
    """How sure it is that the model beats guessing: "clear", "weak" or "none".

    It must win in the rounds and again on the rows set aside. Several
    models and changes were tried, and each is a chance to be lucky, so
    "clear" asks for a large gain, and a larger one without rows set aside.
    "weak" passed a looser rule that data with nothing to learn also passes
    about one time in five. browser/tests/guess_rule_models.py measures this.
    """
    rounds = compare_folds(guesses, scores, higher)
    gain, error = rounds["gain"], rounds["standard_error"]
    if holdout is not None:
        better = holdout["recommended"] - holdout["guess"]
        if not (better > 0 if higher else better < 0):
            return "none"
    if plain_numbers:
        return "clear" if rounds["kept"] else "none"
    if not rounds["kept"] or (holdout is None and gain <= 2 * error):
        return "none"
    return "clear" if gain > (CLEAR_GAIN_ALONE if holdout is None else CLEAR_GAIN) * error else "weak"


def _score_holdout(X_dev, y_dev, X_hold, y_hold, task, best, metric, final, guess_kind) -> dict | None:
    """Score the recommendation once on rows that chose nothing."""
    if X_hold is None:
        return None
    score = metrics_for(task)[metric]
    plain = _fit(X_dev, y_dev, task, best["model"], PLAIN)
    predicted = final.predict(X_hold)
    return {
        "rows": len(X_hold),
        "recommended": score(y_hold, predicted),
        "mistakes": describe_mistakes(y_hold, predicted, task),
        "plain": score(y_hold, plain.predict(X_hold)),
        "guess": _guess_score(y_dev, y_hold, task, metric, guess_kind),
    }


def describe_mistakes(actual, predicted, task) -> dict:
    """Say where predictions went wrong, not only how often.

    Output, classification: {"labels", "table"}, where table[i][j] counts
    rows whose answer was labels[i] and prediction labels[j]; classes past
    the first MAX_CLASSES_SHOWN are pooled under None.
    Output, regression: {"typical", "bias", "points"}: the median size of an
    error, the average error (positive means predictions run high), and
    [actual, predicted] pairs to draw.
    """
    actual, predicted = np.asarray(actual), np.asarray(predicted)
    if task == "classification":
        order = pd.Series(np.concatenate([actual, predicted])).value_counts(sort=False)
        in_answers = pd.Series(actual).value_counts()
        labels = sorted(order.index, key=lambda v: (-int(in_answers.get(v, 0)), str(v)))
        shown = labels[:MAX_CLASSES_SHOWN] + ([None] if len(labels) > MAX_CLASSES_SHOWN else [])
        place = {label: min(i, MAX_CLASSES_SHOWN) for i, label in enumerate(labels)}
        table = np.zeros((len(shown), len(shown)), dtype=int)
        for a, p in zip(actual, predicted):
            table[place[a], place[p]] += 1
        # Rows pooled together are not all correct, so the pool says how many were.
        pooled = sum(a == p for a, p in zip(actual, predicted) if place[a] == MAX_CLASSES_SHOWN)
        return {"labels": shown, "table": table.tolist(), "pooled_correct": int(pooled)}
    errors = predicted - actual
    keep = np.linspace(0, len(actual) - 1, min(len(actual), MAX_POINTS_SHOWN)).astype(int)
    return {"typical": float(np.median(np.abs(errors))), "bias": float(errors.mean()),
            "points": [[float(a), float(p)] for a, p in zip(actual[keep], predicted[keep])]}


def column_importance(pipeline, X_hold, y_hold, task, metric, higher) -> list[dict] | None:
    """How much worse the model does when one column is scrambled.

    Measured on the rows set aside, so it shows what the model relies on
    when facing new rows, and not what it memorised. Two columns that say
    the same thing share the credit, and a high value is not a cause.
    Output: [{"name", "drop", "spread", "matters"}], largest first, or None
    without rows set aside. drop is in the units of the score; matters is
    whether it is clearly more than the luck of the shuffle.
    """
    if X_hold is None:
        return None
    score = metrics_for(task)[metric]
    base = score(y_hold, pipeline.predict(X_hold))
    rng = np.random.default_rng(SEED)
    rows = len(X_hold)
    shuffles = [rng.permutation(rows) for _ in range(SCRAMBLES)]
    repeated = pd.concat([X_hold] * SCRAMBLES, ignore_index=True)
    out = []
    for name in X_hold.columns:
        scrambled = repeated.copy()
        scrambled[name] = np.concatenate([X_hold[name].to_numpy()[s] for s in shuffles])
        predicted = pipeline.predict(scrambled)
        scores = [score(y_hold, predicted[i * rows:(i + 1) * rows]) for i in range(SCRAMBLES)]
        drops = (base - np.array(scores)) * (1 if higher else -1)
        drop, spread = float(drops.mean()), float(drops.std(ddof=1))
        out.append({"name": name, "drop": drop, "spread": spread,
                    "matters": bool(drop > 0 and drop > 2 * spread)})
    return sorted(out, key=lambda c: -c["drop"])


# ----------------------------------------------------------- code export

_SCALERS = {"standard": "StandardScaler", "minmax": "MinMaxScaler", "robust": "RobustScaler"}
_ESTIMATORS = {
    ("logreg", "classification"): ("sklearn.linear_model", "LogisticRegression",
                                   "max_iter=1000, random_state=SEED"),
    ("logreg", "regression"): ("sklearn.linear_model", "LinearRegression", ""),
    ("svm", "classification"): ("sklearn.svm", "SVC", "random_state=SEED"),
    ("svm", "regression"): ("sklearn.svm", "SVR", ""),
    ("random_forest", "classification"): ("sklearn.ensemble", "RandomForestClassifier",
                                          "random_state=SEED"),
    ("random_forest", "regression"): ("sklearn.ensemble", "RandomForestRegressor",
                                      "random_state=SEED"),
    ("gradient_boosting", "classification"): ("sklearn.ensemble", "GradientBoostingClassifier",
                                              "random_state=SEED"),
    ("gradient_boosting", "regression"): ("sklearn.ensemble", "GradientBoostingRegressor",
                                          "random_state=SEED"),
}


def pipeline_code(*, levels: dict, model: str, task: str, X: pd.DataFrame, target: str,
                  n_selected: int | None, csv: dict) -> str:
    """Write the recommended pipeline as a script using scikit-learn alone.

    Every name from the visitor's file goes through repr(), so a column
    heading can never become code.
    """
    roles = column_roles(X)
    when = csv.get("date_column")
    group = csv.get("group_column")
    if when:
        folds, options = "TimeSeriesSplit", ""
    elif group and task == "regression":
        folds, options = "GroupKFold", ""
    else:
        folds = ("StratifiedGroupKFold" if group
                 else "StratifiedKFold" if task == "classification" else "KFold")
        options = ", shuffle=True, random_state=SEED"
    imports = {("sklearn.compose", "ColumnTransformer"), ("sklearn.pipeline", "Pipeline"),
               ("sklearn.model_selection", folds),
               ("sklearn.model_selection", "cross_val_score")}
    blocks = []
    if roles.numeric:
        blocks.append(f'    ("numeric", {_numeric_steps(levels, imports)}, NUMERIC),')
    if roles.categorical:
        blocks.append(f'    ("category", {_category_steps(levels, imports)}, CATEGORY),')

    steps = ['    ("prepare", prepare),']
    if levels["selection"] != "none":
        steps.append(f'    ("select", {_selector(levels, task, n_selected, imports)}),')
    module, name, arguments = _ESTIMATORS[(model, task)]
    imports.add((module, name))
    steps.append(f'    ("model", {name}({arguments})),')

    # Categories are read as text, as the page does; TRUE/FALSE would otherwise fail to encode.
    as_text = ["DATE"] if when and not csv.get("sheet") else []
    as_text += ["GROUP"] if group and csv.get("group_is_text") else []
    read = [repr(csv.get("filename") or "your-data.csv"), 'na_values=["?"]',
            f"dtype=dict.fromkeys(CATEGORY{' + [' + ', '.join(as_text) + ']' if as_text else ''}, str)"]
    excel = csv.get("sheet")
    if excel:
        read.append(f"sheet_name={excel!r}")
        if csv.get("header_row"):
            read.append(f"header={int(csv['header_row'])}")
    else:
        if csv.get("delimiter", ",") != ",":
            read.append(f"sep={csv['delimiter']!r}")
        if csv.get("decimal", ".") != ".":
            read.append(f"decimal={csv['decimal']!r}")
    repeats = ".drop_duplicates()" if csv.get("drop_repeats") else ""
    needed = "TARGET, GROUP" if group else "TARGET"
    scoring = "f1_macro" if task == "classification" else "neg_root_mean_squared_error"
    label = "Macro-F1" if task == "classification" else "RMSE"
    sign = "" if task == "classification" else "-"

    lines = [
        "# Recommended by Pipeline Lab. Needs: pip install pandas scikit-learn"
        + (" openpyxl" if excel else ""),
        "import pandas as pd",
        *_import_lines(imports), "",
        "SEED = 671",
        f"TARGET = {target!r}",
        f"NUMERIC = {roles.numeric!r}",
        f"CATEGORY = {roles.categorical!r}",
        *([f"DATE = {when!r}"] if when else []),
        *([f"GROUP = {group!r}"] if group else []), "",
        f"data = pd.read_{'excel' if excel else 'csv'}({', '.join(read)}){repeats}.dropna(subset=[{needed}])",
        # Excel often holds numbers that were typed as text.
        *(["data[NUMERIC] = data[NUMERIC].apply(pd.to_numeric)"] if excel and roles.numeric else []),
        *([
            "# Oldest rows first; rows without a readable date are left out.",
            f'when = pd.to_datetime(data[DATE], format="mixed", dayfirst={bool(csv.get("day_first"))}, errors="coerce")',
            'data = data.loc[when.dropna().sort_values(kind="stable").index]',
        ] if when else []),
        "X, y = data[NUMERIC + CATEGORY], data[TARGET]", "",
        "prepare = ColumnTransformer([", *blocks, "])",
        "pipeline = Pipeline([", *steps, "])", "",
        "# Each fold fits the preparation on its own training rows, so nothing leaks.",
        *(["# Every fold learns from the past and is tested on the rows that came next.",
           ] if when else []),
        *(["# Rows with the same GROUP are never split between learning and testing."] if group else []),
        f"folds = {folds}(n_splits={FOLDS}{options})",
        f'scores = {sign}cross_val_score(pipeline, X, y, cv=folds, '
        f'{"groups=data[GROUP], " if group else ""}scoring="{scoring}")',
        f'print(f"{label}: {{scores.mean():.3f}} (spread {{scores.std():.3f}})")', "",
        "pipeline.fit(X, y)  # ready for pipeline.predict(new_rows)", "",
    ]
    return "\n".join(lines)


def _import_lines(imports: set) -> list[str]:
    modules: dict[str, list[str]] = {}
    for module, name in sorted(imports):
        modules.setdefault(module, []).append(name)
    return [f"from {module} import {', '.join(names)}" for module, names in modules.items()]


def _numeric_steps(levels: dict, imports: set) -> str:
    if levels["imputation"] == "knn":
        imports.add(("sklearn.impute", "KNNImputer"))
        steps = ['("fill", KNNImputer(n_neighbors=5))']
    else:
        imports.add(("sklearn.impute", "SimpleImputer"))
        steps = [f'("fill", SimpleImputer(strategy="{levels["imputation"]}"))']
    if levels["scaling"] != "none":
        name = _SCALERS[levels["scaling"]]
        imports.add(("sklearn.preprocessing", name))
        steps.append(f'("scale", {name}())')
    return f"Pipeline([{', '.join(steps)}])"


def _category_steps(levels: dict, imports: set) -> str:
    encoders = {
        "onehot": ("OneHotEncoder", 'OneHotEncoder(handle_unknown="ignore")'),
        "ordinal": ("OrdinalEncoder",
                    'OrdinalEncoder(handle_unknown="use_encoded_value", unknown_value=-1)'),
        "target": ("TargetEncoder", "TargetEncoder(cv=5)"),
    }
    name, call = encoders[levels["encoding"]]
    imports.update({("sklearn.impute", "SimpleImputer"), ("sklearn.preprocessing", name)})
    return (f'Pipeline([("fill", SimpleImputer(strategy="most_frequent")), '
            f'("encode", {call})])')


def _selector(levels: dict, task: str, n_selected: int | None, imports: set) -> str:
    suffix = "Classifier" if task == "classification" else "Regressor"
    if levels["selection"] == "rfe":
        imports.update({("sklearn.feature_selection", "RFE"),
                        ("sklearn.tree", f"DecisionTree{suffix}")})
        return (f"RFE(DecisionTree{suffix}(random_state=SEED), "
                f"n_features_to_select={n_selected})")
    score = "mutual_info_classif" if task == "classification" else "mutual_info_regression"
    imports.update({("sklearn.feature_selection", "SelectKBest"),
                    ("sklearn.feature_selection", score)})
    return f"SelectKBest({score}, k={n_selected})"
