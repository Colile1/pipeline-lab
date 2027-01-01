# guess_rule.py: how often each rule calls a useless model useful.
#
# Not a test: it takes a minute and prints a table. It is a first, quick look
# with one simple classifier. The advisor tries several models, which is fooled
# more often: guess_rule_models.py measures that, and set the rule now in use.
# Run: python browser/tests/guess_rule.py
# Data is made up, with five columns and two classes; "signal" 0 means there is
# nothing to learn. A small linear classifier stands in for the real models.
import time

import numpy as np

DRAWS = 20


def macro_f1(actual, predicted):
    """Macro-F1 for 0/1 answers, over the last axis."""
    rows = actual.shape[-1]
    ones = actual.sum(-1) + predicted.sum(-1)
    zeros = 2 * rows - ones
    both_one = (actual & predicted).sum(-1)
    both_zero = ((1 - actual) & (1 - predicted)).sum(-1)
    return (np.where(ones, 2 * both_one / np.maximum(ones, 1), 0)
            + np.where(zeros, 2 * both_zero / np.maximum(zeros, 1), 0)) / 2


def fit(X, y):
    A = np.c_[np.ones(len(X)), X]
    return np.linalg.solve(A.T @ A + 1e-6 * np.eye(A.shape[1]), A.T @ (y - 0.5))


def predict(weights, X):
    return ((np.c_[np.ones(len(X)), X] @ weights) > 0).astype(int)


def fold_numbers(rng, y):
    """Five stratified, shuffled folds."""
    folds = np.empty(len(y), int)
    for label in (0, 1):
        rows = rng.permutation(np.where(y == label)[0])
        folds[rows] = (np.arange(len(rows)) + label) % 5
    return folds


def one_dataset(rng, rows, signal):
    """Which rules would call the model useful on one made-up dataset."""
    X = rng.normal(size=(rows, 5))
    y = (signal * X[:, 0] + rng.logistic(size=rows) > 0).astype(int)
    aside = fold_numbers(rng, y) == 0
    X_dev, y_dev, X_hold, y_hold = X[~aside], y[~aside], X[aside], y[aside]

    def guess(pool, actual):
        return macro_f1(np.broadcast_to(actual, (DRAWS, len(actual))),
                        rng.choice(pool, (DRAWS, len(actual)))).mean()

    folds, gains = fold_numbers(rng, y_dev), []
    for k in range(5):
        learn = folds != k
        predicted = predict(fit(X_dev[learn], y_dev[learn]), X_dev[~learn])
        gains.append(macro_f1(y_dev[~learn], predicted) - guess(y_dev[learn], y_dev[~learn]))
    gains = np.array(gains)
    error, wins = gains.std(ddof=1) / 5 ** 0.5, (gains > 0).sum() >= 4
    score = macro_f1(y_hold, predict(fit(X_dev, y_dev), X_hold))
    constant = macro_f1(y_hold, np.full(len(y_hold), int(y_dev.mean() > 0.5)))
    unseen = score > guess(y_dev, y_hold)
    rounds, strict = wins and gains.mean() > error, wins and gains.mean() > 2 * error
    return score > constant, rounds, rounds and unseen, strict, strict and unseen


if __name__ == "__main__":
    print("rows signal cases | beats a constant | rounds | rounds+aside | rounds, 2 SE | 2 SE+aside")
    for rows in (100, 300, 1000):
        for signal in (0, 0.5, 1):
            rng, started, seen = np.random.default_rng(rows), time.time(), []
            while time.time() - started < 6 and len(seen) < 4000:
                seen.append(one_dataset(rng, rows, signal))
            print(rows, signal, len(seen), np.mean(seen, axis=0).round(3), flush=True)
