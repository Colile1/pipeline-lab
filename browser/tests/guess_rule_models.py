# guess_rule_models.py: how often the advisor itself recommends a useless model.
#
# Not a test: it is slow. guess_rule.py compares rules with a small stand-in
# classifier; this runs the real advisor.run(), with several models and every
# preparation change, because more tries give noise more chances.
# Run:  <engine python> browser/tests/guess_rule_models.py OUT.jsonl SEED0 SECONDS
# It appends one line per dataset, so several runs can add to one table.
import json
import sys
import time
import warnings

import numpy as np
import pandas as pd

from test_advisor import advisor, request_from

DEFAULT = ("logreg", "svm", "random_forest")  # the boxes ticked when the page opens
SETTINGS = [(rows, signal) for signal in (0, 0, 1) for rows in (100, 300)]  # noise twice as often


def dataset(seed, rows, signal):
    """Five columns, two classes; with signal 0 the answer is unrelated to them."""
    rng = np.random.default_rng(seed)
    X = pd.DataFrame(rng.normal(size=(rows, 5)), columns=list("abcde"))
    X["y"] = np.where(signal * X["a"] + rng.logistic(size=rows) > 0, "yes", "no")
    return X


def run_one(seed, rows, signal, models):
    """Run the advisor once and keep the numbers any rule could need."""
    kept = {}
    rule = advisor._beats_guess

    def record(guesses, scores, holdout, higher):
        kept.update(guesses=guesses, scores=scores, holdout=holdout and
                    {k: holdout[k] for k in ("recommended", "guess")})
        return rule(guesses, scores, holdout, higher)

    advisor._beats_guess = record
    try:
        out = advisor.run(request_from(dataset(seed, rows, signal), "y", "classification", models))
    finally:
        advisor._beats_guess = rule
    return {"seed": seed, "rows": rows, "signal": signal, "models": len(models),
            "best": out["best_model"], "endorsed": out["beats_guess"], **kept}


if __name__ == "__main__":
    warnings.simplefilter("ignore")
    path, seed, seconds = sys.argv[1], int(sys.argv[2]), float(sys.argv[3])
    models = advisor.MODELS if "all" in sys.argv[4:] else DEFAULT
    started = time.time()
    while time.time() - started < seconds:
        line = run_one(seed, *SETTINGS[seed % len(SETTINGS)], models)
        with open(path, "a", encoding="utf-8") as out:
            out.write(json.dumps(line) + "\n")
        seed += 1
