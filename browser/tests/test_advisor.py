# Tests for the advisor, run under the engine's own interpreter:
#   <engine>/.venv/python -m pytest browser/tests
import json
import os
import subprocess
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "browser"))
for candidate in (os.environ.get("PIPELINE_LAB_ENGINE"), ROOT.parent / "pipeline-lab-engine",
                  ROOT.parents[1] / "pipeline-lab-engine"):
    if candidate and (Path(candidate) / "src" / "piplab").is_dir():
        sys.path.insert(0, str(Path(candidate) / "src"))
        break

import advisor  # noqa: E402


def request_from(frame, target, task, models=("logreg",), **extra):
    columns = []
    for name in frame.columns.drop(target):
        number = pd.api.types.is_numeric_dtype(frame[name])
        values = [None if pd.isna(v) else (float(v) if number else str(v)) for v in frame[name]]
        columns.append({"name": name, "kind": "number" if number else "category",
                        "values": values})
    return {"columns": columns, "target": {"name": target, "values": frame[target].tolist()},
            "task": task, "models": list(models), **extra}


@pytest.fixture
def mixed():
    """Signal in a small-scale column beside a huge noise column, plus gaps and a category."""
    rng = np.random.default_rng(3)
    n = 300
    signal, noise = rng.normal(size=n), rng.normal(size=n) * 10_000
    colour = rng.choice(["red", "green", "blue"], n)
    answer = np.where(signal + (colour == "red") * 0.8 > 0.3, "yes", "no")
    frame = pd.DataFrame({"signal": signal, "it's \"odd\"": noise, "colour": colour,
                          "answer": answer})
    frame.loc[:30, "signal"] = np.nan
    return frame


def test_scaling_is_kept_for_a_model_that_needs_it(mixed):
    out = advisor.run(request_from(mixed, "answer", "classification", ["svm"]))
    kept = {k["component"] for k in out["models"][0]["final"]["kept"]}
    assert "scaling" in kept
    assert out["holdout"]["recommended"] > out["holdout"]["plain"] > 0
    json.dumps(out)  # must cross into JavaScript unchanged


def test_scaling_never_changes_a_random_forest_enough_to_be_kept(mixed):
    out = advisor.run(request_from(mixed, "answer", "classification", ["random_forest"]))
    scaling = [t for t in out["models"][0]["tests"] if t["component"] == "scaling"]
    assert len(scaling) == 3 and not any(t["kept"] for t in scaling)


def test_pure_noise_is_not_presented_as_a_working_model():
    rng = np.random.default_rng(0)
    frame = pd.DataFrame(rng.normal(size=(400, 5)), columns=list("abcde"))
    frame["y"] = rng.normal(size=400)
    out = advisor.run(request_from(frame, "y", "regression", ["logreg", "svm"]))
    assert out["holdout"]["recommended"] > 0.93 * out["holdout"]["guess"]


@pytest.mark.parametrize("task", ["classification", "regression"])
def test_a_model_of_noise_does_not_beat_guessing_and_a_real_one_does(task):
    """Macro-F1 rates random guessing near 0.5 and one constant answer near 0.33."""
    beaten = 0
    for seed in range(8):
        rng = np.random.default_rng(seed)
        frame = pd.DataFrame(rng.normal(size=(200, 3)), columns=list("abc"))
        frame["y"] = rng.normal(size=200) if task == "regression" else rng.choice(["no", "yes"], 200)
        out = advisor.run(request_from(frame, "y", task))
        beaten += out["beats_guess"]
        if task == "classification":
            assert out["guess_kind"] == "random" and 0.45 < out["guess"] < 0.55
    assert beaten <= 1  # a rule for choosing will be fooled now and then
    frame["y"] = frame["a"] + rng.normal(size=200) if task == "regression" else np.where(frame["a"] > 0, "yes", "no")
    assert advisor.run(request_from(frame, "y", task))["beats_guess"]


def test_evidence_needs_a_larger_gain_when_no_rows_were_set_aside():
    guesses = [0.5] * 5
    clear, modest = [0.8, 0.82, 0.79, 0.81, 0.8], [0.51, 0.62, 0.55, 0.64, 0.56]  # 3.5 errors
    good, bad = {"recommended": 0.7, "guess": 0.5}, {"recommended": 0.4, "guess": 0.5}
    assert [advisor._evidence(guesses, s, h, True) for s in (clear, modest) for h in (good, None)] == [
        "clear", "clear", "clear", "weak"]
    assert advisor._evidence(guesses, clear, bad, True) == "none"
    assert advisor._evidence(guesses, [0.45, 0.6, 0.4, 0.7, 0.5], good, True) == "none"
    lower = [1 - s for s in modest]  # an error, where less is better
    assert advisor._evidence(guesses, lower, {"recommended": 0.3, "guess": 0.5}, False) == "clear"
    # Numbers ask for less, but still for nearly every round and for the unseen rows.
    slight = [0.49, 0.44, 0.51, 0.45, 0.48]
    for plain, answer in ((False, "weak"), (True, "clear")):
        assert advisor._evidence(guesses, slight, {"recommended": 0.4, "guess": 0.5}, False, plain) == answer
    assert advisor._evidence(guesses, slight, {"recommended": 0.6, "guess": 0.5}, False, True) == "none"


def test_guesses_are_judged_on_the_folds_the_models_had(mixed):
    X, y = mixed.drop(columns="answer"), mixed["answer"]
    seen = []
    kind, scores = advisor._guess_folds(X, y, "classification", "f1", True, None)
    folds = advisor.make_splitter("classification", "kfold", n_splits=5, seed=advisor.SEED).split(X, y)
    for learn, test in folds:
        seen.append(advisor._guess_score(y.iloc[learn], y.iloc[test], "classification", "f1", kind))
    assert scores == seen


def test_only_choices_that_can_matter_are_tested(mixed):
    numeric = pd.DataFrame({"a": [1.0, 2.0], "b": [3.0, 4.0]})
    assert advisor.candidate_changes(numeric, False) == {
        "scaling": ["standard", "minmax", "robust"]}
    assert set(advisor.candidate_changes(mixed.drop(columns="answer"), False)) == {
        "scaling", "imputation", "encoding"}


@pytest.mark.parametrize("changed,kept", [
    ([0.6, 0.6, 0.6, 0.6, 0.6], True),
    ([0.5, 0.5, 0.5, 0.5, 0.5], False),   # identical
    ([0.9, 0.5, 0.5, 0.5, 0.5], False),   # one lucky fold
    ([0.4, 0.4, 0.4, 0.4, 0.4], False),   # worse
])
def test_the_bar_for_keeping_a_change(changed, kept):
    assert advisor.compare_folds([0.5] * 5, changed, True)["kept"] is kept


def test_a_lower_error_counts_as_a_gain():
    assert advisor.compare_folds([2.0] * 5, [1.0] * 5, False)["gain"] == 1.0


@pytest.mark.parametrize("rows,labels,message", [
    (20, ["a", "b"] * 10, "At least 40"),
    (60, ["a"] * 60, "only one distinct"),
    (60, ["a"] * 57 + ["rare"] * 3, "'rare' has only 3"),
])
def test_unusable_data_is_refused_with_a_reason(rows, labels, message):
    frame = pd.DataFrame({"x": np.arange(rows, dtype=float), "y": labels})
    with pytest.raises(advisor.AdvisorError, match=message):
        advisor.run(request_from(frame, "y", "classification"))


def test_large_files_are_sampled_and_the_result_says_so():
    rng = np.random.default_rng(1)
    frame = pd.DataFrame({"x": rng.normal(size=5000)})
    frame["y"] = frame.x * 2 + rng.normal(size=5000)
    out = advisor.run(request_from(frame, "y", "regression"))
    assert (out["rows_supplied"], out["rows_used"]) == (5000, advisor.MAX_ROWS)


def test_progress_reaches_the_total(mixed):
    seen = []
    advisor.run(request_from(mixed, "answer", "classification"),
                lambda done, total, label: seen.append((done, total)))
    assert seen[-1][0] == seen[-1][1] == len(seen)


@pytest.mark.parametrize("task,levels,model", [
    ("classification", {"scaling": "robust", "imputation": "knn", "encoding": "target"}, "svm"),
    ("classification", {"selection": "rfe", "encoding": "ordinal"}, "gradient_boosting"),
    ("regression", {"selection": "mutual_info", "imputation": "median"}, "logreg"),
])
def test_the_exported_script_runs_and_matches_the_engine(mixed, tmp_path, task, levels, model):
    """The download is the product: run it as a visitor would, odd column names included."""
    if task == "regression":
        mixed["answer"] = mixed["it's \"odd\""] / 1e4 + np.arange(len(mixed)) / 100
    mixed.to_csv(tmp_path / "d.csv", index=False, sep=";")
    X, y = mixed.drop(columns="answer"), mixed["answer"]
    full = {**advisor.PLAIN, **levels}
    fitted = advisor._fit(X, y, task, model, full)
    kept = advisor.selected_feature_counts(fitted)["n_features_selected"]
    code = advisor.pipeline_code(levels=full, model=model, task=task, X=X, target="answer",
                                 n_selected=kept, csv={"filename": "d.csv", "delimiter": ";"})
    script = tmp_path / "s.py"
    script.write_text(code + "import json; print(json.dumps(pipeline.predict(X).tolist()))\n",
                      encoding="utf-8")
    done = subprocess.run([sys.executable, str(script)], cwd=tmp_path, capture_output=True,
                          text=True, timeout=100)
    assert done.returncode == 0, done.stderr
    exported = json.loads(done.stdout.strip().splitlines()[-1])
    if levels.get("encoding") == "target" or levels.get("selection") == "mutual_info":
        return  # both use random numbers inside, so only a clean run is checked
    assert exported == fitted.predict(X).tolist()


def test_a_model_that_stops_early_is_reported_and_scaling_lets_it_finish():
    """The page warns about this, so the note has to reach it."""
    frame = pd.read_csv(ROOT / "browser" / "examples" / "heart-disease.csv", na_values=["?"])
    out = advisor.run(request_from(frame, "narrowed_artery", "classification"))
    (model,) = out["models"]
    assert model["plain"]["notes"]
    standard = next(t for t in model["tests"] if t["level"] == "standard")
    assert not standard["notes"]


@pytest.mark.parametrize("left_out,rows", [(True, 300), (False, 310)])
def test_the_script_leaves_copies_out_only_when_the_visitor_did(mixed, tmp_path, left_out, rows):
    pd.concat([mixed, mixed.tail(10)]).to_csv(tmp_path / "d.csv", index=False)
    code = advisor.pipeline_code(levels=advisor.PLAIN, model="logreg", task="classification",
                                 X=mixed.drop(columns="answer"), target="answer", n_selected=None,
                                 csv={"filename": str(tmp_path / "d.csv"), "drop_repeats": left_out})
    scope = {}
    exec(code.split("prepare =")[0], scope)  # only the reading part
    assert len(scope["X"]) == rows


def test_the_script_mixes_the_rows_of_a_sorted_file(tmp_path):
    """Files are often sorted by the answer; unmixed folds would then score badly."""
    x = np.linspace(0, 1, 300)
    pd.DataFrame({"x": x, "y": np.sin(6 * x)}).to_csv(tmp_path / "d.csv", index=False)
    code = advisor.pipeline_code(levels=advisor.PLAIN, model="random_forest", task="regression",
                                 X=pd.DataFrame({"x": x}), target="y", n_selected=None,
                                 csv={"filename": str(tmp_path / "d.csv")})
    scope = {}
    exec(code, scope)
    assert scope["scores"].mean() < 0.05


@pytest.mark.parametrize("task", ["classification", "regression"])
def test_predictions_equal_those_of_the_downloaded_script(mixed, tmp_path, task):
    """Two routes to the same answer: the page, and the script run by hand."""
    if task == "regression":
        mixed["answer"] = mixed["it's \"odd\""] / 1e4 + np.arange(len(mixed)) / 100
    old, new = mixed.iloc[:250], mixed.iloc[250:].reset_index(drop=True)
    old.to_csv(tmp_path / "d.csv", index=False)
    out = advisor.run(request_from(old, "answer", task, ["logreg"], csv={"filename": str(tmp_path / "d.csv")}))
    answer = advisor.predict({"columns": request_from(new, "answer", task)["columns"][::-1]})
    scope = {}
    exec(out["code"], scope)
    expected = scope["pipeline"].predict(new.drop(columns="answer"))
    if task == "regression":
        assert answer["predictions"] == pytest.approx(list(expected), rel=1e-5)
    else:
        assert answer["predictions"] == list(expected)
    json.dumps(answer)


def test_rows_unlike_the_learning_rows_are_counted(mixed):
    advisor.run(request_from(mixed, "answer", "classification"))
    new = mixed.head(3).copy()
    new["signal"], new["colour"] = [0.0, 99.0, 0.0], ["red", "mauve", "red"]
    unfamiliar = advisor.predict({"columns": request_from(new, "answer", "classification")["columns"]})["unfamiliar"]
    assert unfamiliar["rows"] == 1
    assert {c["name"] for c in unfamiliar["columns"]} == {"signal", "colour"}


def test_predicting_before_a_test_is_refused():
    advisor._LAST.clear()
    with pytest.raises(advisor.AdvisorError, match="Run the test first"):
        advisor.predict({"columns": []})


@pytest.mark.parametrize("excel", [True, False])
def test_the_script_reads_what_the_page_read(tmp_path, excel):
    """TRUE/FALSE columns, numbers typed as text and a header lower down the sheet."""
    source = ROOT / "browser" / "tests" / "fixtures" / "survey.xlsx"
    if excel:
        pytest.importorskip("openpyxl")
        csv = {"filename": str(source), "sheet": "Data & more", "header_row": 2}
    else:
        rows = [(i * 7 % 11 + 0.5, "Vaal" if i % 3 else "Orkney", bool(i % 2), 10 + i % 4,
                 "yes" if i * 7 % 11 > 5 else "no") for i in range(60)]
        pd.DataFrame(rows, columns=["size", "town", "member", "code", "answer"]).to_csv(tmp_path / "d.csv", index=False)
        csv = {"filename": str(tmp_path / "d.csv")}
    seen = pd.DataFrame({"size": [0.5], "code": [10.0], "town": ["Vaal"], "member": ["TRUE"]})
    code = advisor.pipeline_code(levels=advisor.PLAIN, model="logreg", task="classification", X=seen,
                                 target="answer", n_selected=None, csv=csv)
    assert ("openpyxl" in code) is excel
    scope = {}
    exec(code, scope)
    assert scope["X"].shape == (60, 4)
    assert scope["scores"].mean() > 0.8


def test_the_column_that_matters_comes_first_and_noise_does_not_count(mixed):
    out = advisor.run(request_from(mixed, "answer", "classification", ["random_forest"]))
    by_name = {c["name"]: c for c in out["importance"]}
    assert out["importance"][0]["name"] == "signal" and by_name["signal"]["matters"]
    assert not by_name["it's \"odd\""]["matters"]
    json.dumps(out)


def test_importance_counts_a_lower_error_as_better_and_needs_unseen_rows():
    rng = np.random.default_rng(5)
    frame = pd.DataFrame({"useful": rng.normal(size=300), "noise": rng.normal(size=300)})
    frame["y"] = 3 * frame.useful + rng.normal(size=300) / 10
    out = advisor.run(request_from(frame, "y", "regression"))
    assert [c["matters"] for c in out["importance"]] == [True, False]
    small = advisor.run(request_from(frame.head(100), "y", "regression"))
    assert small["importance"] is None and small["holdout"] is None


def test_the_table_of_mistakes_accounts_for_every_row(mixed):
    out = advisor.run(request_from(mixed, "answer", "classification"))
    mistakes = out["holdout"]["mistakes"]
    assert np.sum(mistakes["table"]) == out["holdout"]["rows"]
    assert set(mistakes["labels"]) == {"yes", "no"}


def test_mistakes_with_many_classes_and_with_numbers():
    actual = [f"c{i % 20}" for i in range(200)]
    many = advisor.describe_mistakes(actual, actual, "classification")
    assert len(many["labels"]) == 13 and many["labels"][-1] is None
    assert np.trace(many["table"]) == 200 and many["pooled_correct"] == 80
    numbers = advisor.describe_mistakes(np.arange(1000.0), np.arange(1000.0) + 2, "regression")
    assert (numbers["typical"], numbers["bias"], len(numbers["points"])) == (2.0, 2.0, 300)


@pytest.fixture
def drifting():
    """A price that climbs: easy to fill in between known days, hard to carry forward."""
    rng = np.random.default_rng(5)
    level = np.cumsum(rng.normal(0.5, 1.0, 400))
    return pd.DataFrame({"level": level, "other": rng.normal(size=400),
                         "price": level * 3 + rng.normal(size=400)})


def test_date_order_shows_what_mixing_the_rows_hides(drifting):
    mixed_up = advisor.run(request_from(drifting, "price", "regression", ["random_forest"]))
    in_order = advisor.run(request_from(drifting, "price", "regression", ["random_forest"], ordered=True))
    assert in_order["ordered"] and not mixed_up["ordered"]
    assert in_order["holdout"]["recommended"] > 3 * mixed_up["holdout"]["recommended"]
    # The rows set aside are the latest fifth, and nothing else.
    actual = [a for a, _ in in_order["holdout"]["mistakes"]["points"]]
    assert actual == drifting["price"].tail(80).tolist()


def test_no_fold_in_date_order_learns_from_a_later_row(drifting, monkeypatch):
    seen, fit = [], advisor._fit
    monkeypatch.setattr(advisor, "_fit", lambda X, y, *a, **k: seen.append(X.index.max()) or fit(X, y, *a, **k))
    X, y = drifting[["level", "other"]].copy(), drifting["price"]
    X.loc[:100, "other"] = np.nan  # a column that starts being recorded later
    splits = advisor._own_splits(X, y, "regression", ordered=True)
    scores, _ = advisor._score(X, y, "regression", "logreg", advisor.PLAIN, splits)
    first_tested = [test[0] for _, test in splits]
    assert len(scores["rmse"]) == advisor.FOLDS
    assert all(last < first for last, first in zip(seen, first_tested))


def test_date_order_keeps_the_latest_rows_and_refuses_a_flat_start():
    n = advisor.MAX_ROWS + 500
    X, y, _ = advisor._sample(pd.DataFrame({"x": np.arange(n, dtype=float)}), pd.Series(np.arange(n)), "regression", True)
    assert (X["x"].iloc[0], X["x"].iloc[-1], y.iloc[-1]) == (500, n - 1, n - 1)
    flat = pd.DataFrame({"x": np.arange(120.0), "y": ["no"] * 60 + ["yes", "no"] * 30})
    with pytest.raises(advisor.AdvisorError, match="earliest rows all have the same answer"):
        advisor.run(request_from(flat, "y", "classification", ordered=True))


@pytest.mark.parametrize("day_first,written", [(True, "%d/%m/%Y"), (False, "%m/%d/%Y"), (False, "%Y-%m-%d"),
                                               (False, "%Y/%m/%d %H:%M")])
def test_the_script_sorts_by_date_as_the_page_did(drifting, tmp_path, day_first, written):
    data = drifting.head(140).copy()  # too few to set rows aside, so the page and the script see the same rows
    data.insert(0, "day", pd.date_range("2025-01-01", periods=140).strftime(written))
    shuffled = pd.concat([data, data.head(1).assign(day="soon")]).sample(frac=1, random_state=1)
    shuffled.to_csv(tmp_path / "d.csv", index=False)
    out = advisor.run(request_from(data.drop(columns="day"), "price", "regression", ordered=True, csv={
        "filename": str(tmp_path / "d.csv"), "date_column": "day", "day_first": day_first}))
    scope = {}
    exec(out["code"], scope)
    assert scope["data"]["day"].tolist() == data["day"].tolist()
    assert scope["scores"].mean() == pytest.approx(out["models"][0]["final"]["mean"])


def clinic(patients=60, visits=6, signal=0.0, seed=4):
    """Several visits per patient. Without signal, only recognising the patient helps."""
    rng = np.random.default_rng(seed)
    who = np.repeat(np.arange(patients), visits)
    sick = rng.permutation(np.arange(patients) % 2)
    habit = rng.normal(size=(patients, 3)) + signal * sick[:, None]
    frame = pd.DataFrame(habit[who] + rng.normal(scale=0.05, size=(len(who), 3)), columns=list("abc"))
    frame["patient"] = [f"P{w + 1}" for w in who]
    frame["score"] = habit[who, 0] + rng.normal(scale=0.3, size=len(who))
    frame["sick"] = np.where(sick[who] == 1, "yes", "no")
    return frame.sample(frac=1, random_state=seed).reset_index(drop=True)


def grouped_request(frame, target, task, models, **extra):
    features = frame.drop(columns=["patient", *({"score", "sick"} - {target})])
    return request_from(features, target, task, models, groups=frame["patient"].tolist(), **extra)


def test_keeping_patients_together_shows_when_a_model_only_recognises_them():
    frame = clinic()
    together = grouped_request(frame, "sick", "classification", ["random_forest"])
    mixed_up = advisor.run({**together, "groups": None})
    out = advisor.run(together)
    assert mixed_up["groups"] is None and mixed_up["holdout"]["recommended"] > 0.95
    assert out["models"][0]["plain"]["mean"] < 0.65 and not out["beats_guess"]
    assert out["groups"]["tested"] + out["groups"]["set_aside"] == 60
    real = advisor.run(grouped_request(clinic(signal=2.0), "sick", "classification", ["random_forest"]))
    # What is true of new patients still shows. The rounds are used here because the
    # 12 patients set aside are too few: their score moved from 0.76 to 1.0 with the seed.
    assert real["models"][0]["plain"]["mean"] > 0.85
    json.dumps(out)


@pytest.mark.parametrize("task,target", [("classification", "sick"), ("regression", "score")])
def test_no_group_is_ever_on_both_sides(task, target):
    frame = clinic(patients=45, visits=5)
    # One patient with far more rows than the others must not upset the split.
    frame = pd.concat([frame, frame[frame.patient == "P7"].sample(60, replace=True, random_state=1)], ignore_index=True)
    X, y, who = frame[list("abc")], frame[target], frame["patient"]
    dev, hold = advisor._set_aside(X, y, task, groups=who)
    assert not set(who[dev]) & set(who[hold]) and len(dev) + len(hold) == len(frame)
    assert 0.1 < len(hold) / len(frame) < 0.3
    splits = advisor._own_splits(X, y, task, groups=who)
    assert sorted(np.concatenate([test for _, test in splits])) == list(range(len(frame)))
    assert all(not set(who.iloc[learn]) & set(who.iloc[test]) for learn, test in splits)


@pytest.mark.parametrize("groups,labels,message", [
    (["a", "b", "c", "d"] * 30, ["yes", "no", "no"] * 40, "only 4 groups"),
    ([f"g{i // 6}" for i in range(120)], ["yes"] * 6 + ["no"] * 114, "'yes' is found in only one group"),
])
def test_groups_that_cannot_give_an_honest_score_are_refused(groups, labels, message):
    frame = pd.DataFrame({"x": np.arange(120.0), "y": labels})
    with pytest.raises(advisor.AdvisorError, match=message):
        advisor.run(request_from(frame, "y", "classification", groups=groups))


def test_groups_and_date_order_are_not_mixed_and_few_groups_leave_nothing_aside():
    frame = clinic(patients=8, visits=25)
    request = grouped_request(frame, "score", "regression", ["logreg"])
    out = advisor.run(request)
    assert out["holdout"] is None and out["groups"] == {"tested": 8, "set_aside": 0}
    with pytest.raises(advisor.AdvisorError, match="not both"):
        advisor.run({**request, "ordered": True})


@pytest.mark.parametrize("task,target,named", [("classification", "sick", True), ("classification", "sick", False),
                                               ("regression", "score", True), ("regression", "score", False)])
def test_the_script_keeps_the_same_groups_together(tmp_path, task, target, named):
    frame = clinic(patients=28, visits=5, signal=1.0)  # under 150 rows, so nothing is set aside
    if not named:  # numbers sort differently from text, which would change the folds
        frame["patient"] = [int(p[1:]) for p in frame["patient"]]
    stray = frame.head(1).assign(patient=None)  # no patient: left out by the page and the script
    file = pd.concat([frame.astype({"patient": object}), stray]).drop(columns=list({"score", "sick"} - {target}))
    file.to_csv(tmp_path / "d.csv", index=False)
    out = advisor.run(grouped_request(frame, target, task, ["logreg"], csv={
        "filename": str(tmp_path / "d.csv"), "group_column": "patient", "group_is_text": named}))
    scope = {}
    exec(out["code"], scope)
    assert len(scope["X"]) == 140 and "patient" not in scope["X"]
    assert scope["scores"].mean() == pytest.approx(out["models"][0]["final"]["mean"])
