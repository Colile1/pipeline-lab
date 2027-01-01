# guess_rule_models.py: how often the advisor itself recommends a useless model.
#
# Not a test: it is slow. guess_rule.py compares rules with a small stand-in
# classifier; this runs the real advisor.run(), with several models and every
# preparation change, because more tries give noise more chances.
# Run:  <engine python> browser/tests/guess_rule_models.py OUT.jsonl SEED0 SECONDS
# It appends one line per dataset, so several runs can add to one table.
# Add "all" for all four models, and "shapes" or "amounts" for other kinds of data.
import json
import sys
import time
import warnings

import numpy as np
import pandas as pd

from test_advisor import advisor, request_from

DEFAULT = ("logreg", "svm", "random_forest")  # the boxes ticked when the page opens
SETTINGS = [(rows, signal) for signal in (0, 0, 1) for rows in (100, 300)]  # noise twice as often

SHAPES = {"two": ("two",), "shapes": ("numbers", "three", "groups", "order"),
          "amounts": ("numbers", "skewed")}
NEW_SEEDS = 50_000_000  # "amounts" confirms a rule chosen on "shapes", so it needs fresh data
GROUP_SIZE = 10
DRIFT = 0.9  # how much of one row carries over to the next, for rows in date order


def wander(noise):
    """Make each row resemble the one before it, as measurements over time do."""
    for row in range(1, len(noise)):
        noise[row] = DRIFT * noise[row - 1] + (1 - DRIFT ** 2) ** 0.5 * noise[row]
    return noise


def dataset(seed, rows, signal, shape="two"):
    """Five columns; with signal 0 the answer is unrelated to them.

    Groups and order are the hard case on purpose: the columns and the answer
    each have a pattern within a group or over time, but not a shared one.
    """
    rng = np.random.default_rng(seed)
    columns, noise = rng.normal(size=(rows, 5)), rng.logistic(size=rows)
    group = np.arange(rows) // GROUP_SIZE
    if shape == "groups":
        columns = (columns + rng.normal(size=(group[-1] + 1, 5))[group]) / 2 ** 0.5
        noise += 2 * rng.normal(size=group[-1] + 1)[group]
    if shape == "order":
        columns, noise = wander(columns), wander(noise)
    X = pd.DataFrame(columns, columns=list("abcde"))
    answer = signal * X["a"] + noise
    if shape == "numbers":
        X["y"] = answer
    elif shape == "skewed":  # like prices: most are small and a few are huge
        X["y"] = np.exp(answer / 2)
    elif shape == "three":
        X["y"] = pd.qcut(answer, 3, labels=["low", "middle", "high"]).astype(str)
    else:
        X["y"] = np.where(answer > 0, "yes", "no")
    return X, group


def run_one(seed, rows, signal, models, shape="two"):
    """Run the advisor once and keep the numbers any rule could need."""
    data, group = dataset(seed, rows, signal, shape)
    task = "regression" if shape in SHAPES["amounts"] else "classification"
    request = request_from(data, "y", task, models, ordered=shape == "order",
                           groups=group.tolist() if shape == "groups" else None)
    kept = {}
    rule = advisor._evidence

    def record(guesses, scores, holdout, higher, **kind):
        kept.update(guesses=guesses, scores=scores, holdout=holdout and
                    {k: holdout[k] for k in ("recommended", "guess")})
        return rule(guesses, scores, holdout, higher, **kind)

    advisor._evidence = record
    try:
        out = advisor.run(request)
    except advisor.AdvisorError as refused:  # the page would show this and no model
        return {"seed": seed, "shape": shape, "rows": rows, "signal": signal,
                "models": len(models), "refused": str(refused)}
    finally:
        advisor._evidence = rule
    return {"seed": seed, "shape": shape, "rows": rows, "signal": signal, "models": len(models),
            "best": out["best_model"], "evidence": out["evidence"],
            "endorsed": out["beats_guess"], **kept}


if __name__ == "__main__":
    warnings.simplefilter("ignore")
    path, seed, seconds = sys.argv[1], int(sys.argv[2]), float(sys.argv[3])
    models = advisor.MODELS if "all" in sys.argv[4:] else DEFAULT
    kind = next((name for name in SHAPES if name in sys.argv[4:]), "two")
    shapes = SHAPES[kind]
    seed += NEW_SEEDS if kind == "amounts" else 0
    settings = [(*setting, shape) for shape in shapes for setting in SETTINGS]
    started = time.time()
    while time.time() - started < seconds:
        rows, signal, shape = settings[seed % len(settings)]
        line = run_one(seed, rows, signal, models, shape)
        with open(path, "a", encoding="utf-8") as out:
            out.write(json.dumps(line) + "\n")
        seed += 1
