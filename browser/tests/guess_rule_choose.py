# guess_rule_choose.py: compare rules on the output of guess_rule_models.py.
#
# The choice was fixed before the results were seen: a rule may recommend at
# most TARGET of the useless models in every setting, and of those rules the
# one that finds the most real signal wins. It is chosen on half of
# the datasets and confirmed on the other, so the quoted rates are not flattered by the choice.
# Run: python browser/tests/guess_rule_choose.py FOLDER_WITH_JSONL
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

TARGET = 0.10
ERRORS = (1, 1.5, 2, 2.5, 3, 4)  # how many standard errors the gain must exceed
WINS = (4, 5)


def load(folder):
    lines = [json.loads(line) for path in Path(folder).rglob("*.jsonl")
             for line in path.read_text(encoding="utf-8").splitlines()]
    refused = sum("refused" in line for line in lines)
    print(f"refused, with a reason: {refused} of {len(lines)}")
    frame = pd.DataFrame([line for line in lines if "refused" not in line])
    if "shape" not in frame:
        frame["shape"] = "two"
    # An error is better when it is smaller, so its sign is turned around.
    sign = np.where(frame["shape"].isin(["numbers", "skewed"]), -1, 1)
    gains = np.array(frame["scores"].tolist()) - np.array(frame["guesses"].tolist())
    gains *= sign[:, None]
    frame["gain"] = gains.mean(axis=1)
    frame["error"] = gains.std(axis=1, ddof=1) / gains.shape[1] ** 0.5
    frame["wins"] = (gains > 0).sum(axis=1)
    frame["unseen"] = [h is None or s * h["recommended"] > s * h["guess"]
                       for h, s in zip(frame["holdout"], sign)]
    return frame


def endorses(frame, errors, wins):
    return (frame["gain"] > errors * frame["error"]) & (frame["wins"] >= wins) & frame["unseen"]


def table(frame, errors, wins):
    """Share recommended, by number of models, rows and signal."""
    return endorses(frame, errors, wins).groupby([frame["models"], frame["rows"], frame["signal"]]).mean()


def compare(data):
    """Print the live rule's rates, then choose on one half and confirm on the other."""
    keys = ["models", "rows", "signal"]
    print("datasets:\n", data.groupby(keys).size().unstack(), sep="")
    print("live rule recommends:\n", data.groupby(keys)["endorsed"].mean().unstack().round(3), sep="")
    print("live rule, by the model that came first (no signal):\n",
          data[data.signal == 0].groupby("best")["endorsed"].agg(["mean", "size"]).round(3), sep="")
    # Settings repeat every len(SETTINGS) seeds, so whole blocks keep the halves alike.
    block = data["seed"] // (6 if set(data["shape"]) == {"two"} else 24) % 2
    half = {"choose": data[block == 0], "confirm": data[block == 1]}
    for rows, few in ((100, True), (300, False)):
        print(f"\n{rows} rows, {'nothing' if few else 'a fifth'} set aside")
        allowed = []
        for errors in ERRORS:
            for wins in WINS:
                part = half["choose"][half["choose"]["rows"] == rows]
                rates = table(part, errors, wins).unstack()
                noise, signal = rates[0].max(), rates[1].min()
                print(f"  gain > {errors} errors, {wins} wins: useless {noise:.3f}, signal {signal:.3f}")
                if noise <= TARGET:
                    allowed.append((signal, errors, wins))
        if allowed:
            _, errors, wins = max(allowed)
            part = half["confirm"][half["confirm"]["rows"] == rows]
            print(f"  chosen: {errors} errors, {wins} wins. On the other half:")
            print(table(part, errors, wins).unstack().round(3).to_string())


if __name__ == "__main__":
    for name, part in load(sys.argv[1]).groupby("shape"):
        print(f"\n===== {name} =====")
        compare(part.reset_index(drop=True))
