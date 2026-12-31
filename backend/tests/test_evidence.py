# evidence.py feeds advice to the public, so its direction and its exclusions
# are checked on small invented rows where the right answer is obvious.
import pytest

from app.core import evidence


def run(dataset, option, *, f1=None, rmse=None, categorical=1, rate=None):
    task = "regression" if rmse is not None else "classification"
    return {"dataset": dataset, "model": "svm", "task_type": task, "f1_mean": f1,
            "rmse_mean": rmse, "n_categorical": categorical, "injected_rate": rate,
            "n_rows_before_deletion": 100, "n_features_raw": 4, "class_balance": None,
            "scaling": option, "encoding": option}


def build(monkeypatch, choice, reference, rows, excluded=()):
    monkeypatch.setattr(evidence, "ARMS", ((choice, "sweep", reference, excluded),))
    monkeypatch.setattr(evidence.catalogue, "runs", lambda **_: {"rows": rows})
    return evidence.build()["effects"]


def test_a_gain_is_positive_for_both_kinds_of_score(monkeypatch):
    effects = build(monkeypatch, "scaling", "none", [
        run("a", "none", f1=0.5), run("a", "standard", f1=0.6),
        run("b", "none", rmse=10.0), run("b", "standard", rmse=8.0)])
    assert {e["dataset"]: e["gain"] for e in effects} == {
        "a": pytest.approx(10.0), "b": pytest.approx(20.0)}


def test_encoding_is_not_credited_where_there_was_nothing_to_encode(monkeypatch):
    rows = [run("a", "onehot", f1=0.5, categorical=0), run("a", "target", f1=0.5, categorical=0)]
    assert build(monkeypatch, "encoding", "onehot", rows) == []


def test_excluded_options_and_missing_references_are_left_out(monkeypatch):
    rows = [run("a", "none", f1=0.5), run("a", "robust", f1=0.9), run("b", "standard", f1=0.9)]
    assert build(monkeypatch, "scaling", "none", rows, excluded=("robust",)) == []


def test_the_newest_run_wins(monkeypatch):
    rows = [run("a", "standard", f1=0.7), run("a", "standard", f1=0.1), run("a", "none", f1=0.5)]
    assert build(monkeypatch, "scaling", "none", rows)[0]["gain"] == pytest.approx(20.0)
