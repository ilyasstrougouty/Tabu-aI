"""Check search semantics independently of model quality."""

import math
from itertools import groupby

import pytest

import engine


METHODS = ["tabu", "random", "grid"]


def test_validation_is_paired_and_test_set_is_held_back(monkeypatch):
    # Track data flowing through the actual pipelines, including the refit.
    calls = []
    original_pipeline = engine._pipeline

    def spy_pipeline(x, options, params, seed):
        pipeline = original_pipeline(x, options, params, seed)
        fit, predict = pipeline.fit, pipeline.predict

        def record_fit(frame, labels):
            calls.append((seed, "fit", set(frame.index), params))
            return fit(frame, labels)

        def record_predict(frame):
            calls.append((seed, "predict", set(frame.index), params))
            return predict(frame)

        pipeline.fit = record_fit
        pipeline.predict = record_predict
        return pipeline

    monkeypatch.setattr(engine, "_pipeline", spy_pipeline)
    config = dict(dataset="iris", model="tree", budget=3, repeats=2, methods=METHODS, seed=72)
    results = engine.run(config)["runs"]
    assert len(results) == 6
    assert len(calls) == 6 * 8  # 3 trials and a refit, one prediction each
    pairs = {}
    for i, run in enumerate(results):
        seed = run["seed"]
        assert seed == 71 + run["repeat"]
        batch = calls[i * 8:(i + 1) * 8]
        assert all(call[0] == seed for call in batch)
        assert [call[1] for call in batch] == ["fit", "predict"] * 4
        train, validation, dev, test = [batch[j][2] for j in (0, 1, 6, 7)]
        assert all(batch[j][2] == train for j in (2, 4))
        assert all(batch[j][2] == validation for j in (3, 5))
        assert train.isdisjoint(validation) and dev == train | validation
        assert test.isdisjoint(dev) and len(test | dev) == 150
        assert batch[6][3] == run["best"]["params"]
        split = train, validation, test
        assert pairs.setdefault(seed, split) == split
    assert pairs[72] != pairs[73]


@pytest.mark.parametrize("dataset,metric,model", [
    ("iris", "accuracy", "forest"), ("iris", "recall", "tree"),
    ("wine", "precision", "tree"), ("wine", "f1", "knn"),
    ("diabetes", "mae", "tree"), ("diabetes", "rmse", "forest"),
    ("diabetes", "r2", "knn"),
    ("digits", "accuracy", "tree"), ("friedman", "rmse", "tree"),
])
def test_model_and_metric_direction(dataset, metric, model):
    config = dict(dataset=dataset, metric=metric, model=model, budget=4, neighbors=2)
    run = engine.run(config)["runs"][0]
    scores = [t["score"] for t in run["trials"]]
    choose = min if metric in ("mae", "rmse") else max
    assert math.isfinite(run["testScore"])
    assert run["best"]["score"] == choose(scores)
    assert [t["bestScore"] for t in run["trials"]] == [choose(scores[:i]) for i in range(1, 5)]
    assert run["fitTime"] >= run["refitTime"] > 0


def test_exhaustion_reproducibility_and_discrete_space():
    config = dict(dataset="wine", model="knn", budget=50, methods=METHODS, ranges={
        "n_neighbors": {"min": 1, "max": 5, "step": 2},
        "p": {"min": 1, "max": 2, "step": 1},
    })
    assert engine.normalize_config(config)["budget"] == 6
    first, second = engine.run(config)["runs"], engine.run(config)["runs"]
    assert [run["method"] for run in first] == METHODS
    for a, b in zip(first, second):
        sequence = [(t["params"], t["score"]) for t in a["trials"]]
        assert sequence == [(t["params"], t["score"]) for t in b["trials"]]
        assert len(sequence) == 6
        assert {(p["n_neighbors"], p["p"]) for p, _ in sequence} == {
            (k, p) for k in (1, 3, 5) for p in (1, 2)
        }


def test_tabu_admissibility_and_aspiration():
    options = engine.normalize_config(dict(model="tree", budget=50, neighbors=5, tenure=5))
    # Monotonically improving scores guarantee an aspiration when a reversal is proposed.
    for monotonic in (True, False):
        counter = iter(range(50))

        def objective(params):
            return (next(counter) if monotonic else 1), 0.0

        trials, best = engine._search(options, "tabu", 42, objective, lambda trial: None)
        assert len(trials) == len({tuple(t["params"].items()) for t in trials}) == 50
        assert any(t["tabu"] for t in trials)
        assert any(t["aspiration"] for t in trials) == monotonic
        assert best["score"] == (49 if monotonic else 1)
        for _, batch in groupby(trials, key=lambda t: t["step"]):
            group = list(batch)
            allowed = [t for t in group if not t["tabu"] or t["aspiration"] or t["released"]]
            selected = [t for t in group if t["selected"]]
            assert len(selected) == 1 and selected[0] in allowed
            assert selected[0]["score"] == max(t["score"] for t in allowed)


@pytest.mark.parametrize("change", [
    {"metric": "r2"}, {"repeats": 0}, {"seed": -1}, {"tenure": 0},
    {"neighbors": 0}, {"methods": ["tabu", "tabu"]}, {"target": "no-such-column"},
    {"ranges": {"max_depth": {"min": 12, "max": 3}}},
    {"ranges": {"max_depth": {"step": 0}}},
    {"ranges": {"max_depth": {"step": 0.1}}},
])
def test_invalid_configuration(change):
    with pytest.raises(ValueError):
        engine.normalize_config(change)
