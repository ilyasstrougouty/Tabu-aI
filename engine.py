"""Moteur local TabuTune. Tous les scores sont exprimés dans l'unité de la métrique."""

from copy import deepcopy
import csv
from decimal import Decimal
from functools import lru_cache
import math
from pathlib import Path
import random
from time import perf_counter

import numpy as np
import pandas as pd
from sklearn import datasets, metrics
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestClassifier, RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.model_selection import train_test_split
from sklearn.neighbors import KNeighborsClassifier, KNeighborsRegressor
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler
from sklearn.tree import DecisionTreeClassifier, DecisionTreeRegressor


def _friedman():
    x, y = datasets.make_friedman1(n_samples=1000, n_features=10, noise=1.0, random_state=42)
    return pd.DataFrame(x, columns=[f"x{i}" for i in range(1, 11)]).assign(target=y)


SAMPLES = {
    "digits": ("Digits", "classification", lambda: datasets.load_digits(as_frame=True).frame),
    "friedman": ("Friedman 1 (synthétique)", "regression", _friedman),
    "iris": ("Iris", "classification", lambda: datasets.load_iris(as_frame=True).frame),
    "wine": ("Wine", "classification", lambda: datasets.load_wine(as_frame=True).frame),
    "diabetes": ("Diabetes", "regression", lambda: datasets.load_diabetes(as_frame=True).frame),
}
METRICS = {
    "classification": ["accuracy", "precision", "recall", "f1"],
    "regression": ["mae", "rmse", "r2"],
}
ESTIMATORS = {
    "forest": ("Random Forest", RandomForestClassifier, RandomForestRegressor),
    "tree": ("Decision Tree", DecisionTreeClassifier, DecisionTreeRegressor),
    "knn": ("K-Nearest Neighbors", KNeighborsClassifier, KNeighborsRegressor),
}


def _domain(start, end, step, low, high, integer=True):
    return dict(min=start, max=end, step=step, low=low, high=high, integer=integer)


_TREE = {
    "max_depth": _domain(2, 15, 1, 1, 100),
    "min_samples_split": _domain(2, 12, 1, 2, 1000),
    "min_samples_leaf": _domain(1, 6, 1, 1, 1000),
}
DOMAINS = {
    "forest": {"n_estimators": _domain(10, 60, 10, 1, 1000), **_TREE},
    "tree": {**_TREE, "ccp_alpha": _domain(0, 0.01, 0.001, 0, 1, False)},
    "knn": {"n_neighbors": _domain(1, 15, 1, 1, 500), "p": _domain(1, 2, 1, 1, 2)},
}


@lru_cache(maxsize=len(SAMPLES))
def _sample(key):
    return SAMPLES[key][2]()


def _metadata(frame, key, name, task, target):
    return dict(id=key, name=name, rows=len(frame), columns=frame.columns.tolist(),
                target=target, task=task)


def catalog():
    return {
        "datasets": [_metadata(_sample(k), k, name, task, "target")
                     for k, (name, task, _) in SAMPLES.items()],
        "models": [dict(id=k, name=v[0], params=deepcopy(DOMAINS[k]))
                   for k, v in ESTIMATORS.items()],
        "metrics": deepcopy(METRICS),
    }


def _csv(path):
    try:
        with Path(path).open(encoding="utf-8-sig", newline="") as stream:
            header = stream.readline()
            delimiter = csv.Sniffer().sniff(header, delimiters=",;\t|").delimiter
            columns = [s.strip() for s in next(csv.reader([header], delimiter=delimiter))]
            if not 2 <= len(columns) <= 100 or not all(columns) or len(set(columns)) != len(columns):
                raise ValueError("Le CSV doit contenir de 2 à 100 colonnes avec des noms distincts et non vides.")
            stream.seek(0)
            frame = pd.read_csv(stream, sep=delimiter, nrows=20001)
    except (OSError, csv.Error, UnicodeError, pd.errors.ParserError, pd.errors.EmptyDataError) as exc:
        raise ValueError("CSV illisible. Utilisez UTF-8, un en-tête et un séparateur cohérent.") from exc
    if not isinstance(frame.index, pd.RangeIndex) or len(frame.columns) != len(columns):
        raise ValueError("Le nombre de champs du CSV ne correspond pas à son en-tête.")
    frame.columns = columns
    if not 10 <= len(frame) <= 20000:
        raise ValueError("Le CSV doit contenir de 10 à 20 000 lignes de données.")
    if delimiter == ";":  # Accepter aussi les décimales françaises.
        for column in frame.select_dtypes(exclude="number"):
            values = frame[column].astype("string").str.replace(",", ".", regex=False)
            numeric = pd.to_numeric(values, errors="coerce")
            if numeric.count() == frame[column].count():
                frame[column] = numeric.astype(float)
    return frame


def _csv_defaults(frame):
    target = "target" if "target" in frame else frame.columns[-1]
    y = frame[target]
    regression = pd.api.types.is_numeric_dtype(y) and (
        y.nunique() > min(20, len(frame) // 4) or (y.dropna() % 1 != 0).any()
    )
    return target, "regression" if regression else "classification"


def inspect_csv(path, id, name):
    frame = _csv(path)
    target, task = _csv_defaults(frame)
    return _metadata(frame, id, name, task, target)


def _axis(spec):
    # Decimal avoids losing the last point of a grid like 0, 0.1, 0.2, 0.3.
    start, stop, step = (Decimal(str(spec[key])) for key in ("min", "max", "step"))
    size = int((stop - start) // step) + 1
    if size > 10000:
        raise ValueError("Trop de valeurs pour un paramètre. Augmentez son pas.")
    cast = int if type(spec["min"]) is int else float
    return [cast(start + i * step) for i in range(size)]


def _ranges(raw, model):
    domains = DOMAINS[model]
    if not isinstance(raw, dict) or set(raw) - set(domains):
        raise ValueError("Les paramètres ne correspondent pas au modèle.")
    result = {}
    for key, domain in domains.items():
        spec = raw.get(key, domain)
        if not isinstance(spec, dict):
            raise ValueError(f"Plage incorrecte pour {key}.")
        values = {}
        for field in ("min", "max", "step"):
            v = spec.get(field, domain[field])
            if type(v) not in (int, float) or not -10000 <= v <= 10000:
                raise ValueError(f"Valeur incorrecte pour {key}.")
            if domain["integer"] and int(v) != v:
                raise ValueError(f"{key} exige des nombres entiers.")
            values[field] = int(v) if domain["integer"] else float(v)
        if not domain["low"] <= values["min"] <= values["max"] <= domain["high"]:
            raise ValueError(f"Bornes incorrectes pour {key} ({domain['low']} à {domain['high']}).")
        if values["step"] < 1e-12:
            raise ValueError(f"Le pas de {key} doit être positif et supérieur ou égal à 10⁻¹².")
        result[key] = values
    return result


def _prepare(config, csv_path):
    if not isinstance(config, dict):
        raise ValueError("Configuration attendue.")
    dataset = config.get("dataset", "iris")
    if not isinstance(dataset, str) or not dataset:
        raise ValueError("Jeu de données incorrect.")
    if dataset in SAMPLES:
        frame = _sample(dataset)
        default_target, default_task = "target", SAMPLES[dataset][1]
    elif csv_path is not None:
        frame = _csv(csv_path)
        default_target, default_task = _csv_defaults(frame)
    else:
        raise ValueError("Jeu de données introuvable.")
    target = config.get("target", default_target)
    task = config.get("task", default_task)
    model = config.get("model", "forest")
    if not isinstance(target, str) or target not in frame:
        raise ValueError("Choisissez une colonne cible du jeu de données.")
    if not isinstance(task, str) or task not in METRICS:
        raise ValueError("Tâche inconnue.")
    if not isinstance(model, str) or model not in ESTIMATORS:
        raise ValueError("Modèle inconnu.")
    metric = config.get("metric", METRICS[task][0])
    if metric not in METRICS[task]:
        raise ValueError("Métrique incompatible avec cette tâche.")
    methods = config.get("methods", ["tabu"])
    if (not isinstance(methods, list) or not methods
            or any(m not in ("tabu", "random", "grid") for m in methods)
            or len(set(methods)) != len(methods)):
        raise ValueError("Choisissez au moins une méthode de recherche, sans doublon.")
    ranges = _ranges(config.get("ranges", {}), model)
    options = dict(dataset=dataset, target=target, task=task, model=model,
                   metric=metric, ranges=ranges, methods=methods)
    for key, label, default, low, high in [
        ("budget", "Budget", 20, 1, 200), ("repeats", "Répétitions", 1, 1, 5),
        ("seed", "Graine", 42, 0, 2147483647), ("tenure", "Durée tabou", 3, 1, 30),
        ("neighbors", "Voisins", 4, 1, 30),
    ]:
        value = config.get(key, default)
        if type(value) is not int or not low <= value <= high:
            raise ValueError(f"{label} doit être un entier entre {low} et {high}.")
        options[key] = value
    total = math.prod(len(_axis(spec)) for spec in ranges.values())
    options["budget"] = min(total, options["budget"])

    x, y = frame.drop(columns=target), frame[target]
    if y.isna().any() or (pd.api.types.is_numeric_dtype(y) and not np.isfinite(y).all()):
        raise ValueError("La cible contient des valeurs manquantes ou infinies.")
    if np.isinf(x.select_dtypes(include="number").to_numpy(dtype=float)).any():
        raise ValueError("Certaines variables contiennent des valeurs infinies.")
    if not x.notna().any().any():
        raise ValueError("Les colonnes explicatives sont toutes vides.")
    if task == "classification":
        if not pd.api.types.is_integer_dtype(y):
            y = y.astype(str)
        counts = y.value_counts()
        if len(counts) < 2 or counts.min() < 5:
            raise ValueError("Il faut au moins deux classes et cinq exemples par classe. Pour une cible continue, choisissez la régression.")
    else:
        y = pd.to_numeric(y, errors="coerce")
        if not np.isfinite(y).all() or y.nunique() < 2:
            raise ValueError("En régression, la cible doit être numérique, finie et non constante.")
    n_dev = len(frame) - math.ceil(len(frame) * 0.2)
    n_train = n_dev - math.ceil(n_dev * 0.25)
    if model == "knn" and max(_axis(ranges["n_neighbors"])) > n_train:
        raise ValueError(f"Pour ces données, limitez n_neighbors à {n_train}.")
    return options, x, y


def normalize_config(config, csv_path=None):
    """Validate before starting a job, filling all defaults and capping the budget."""
    return _prepare(config, csv_path)[0]


def _pipeline(x, options, params, seed):
    numeric = x.select_dtypes(include=["number", "bool"]).columns.tolist()
    categorical = [col for col in x if col not in numeric]
    numeric_steps = [SimpleImputer(strategy="median", keep_empty_features=True)]
    model = options["model"]
    if model == "knn":
        numeric_steps.append(StandardScaler())
    transform = ColumnTransformer([
        ("num", make_pipeline(*numeric_steps), numeric),
        ("cat", make_pipeline(SimpleImputer(strategy="constant", fill_value="(absent)"),
                              OneHotEncoder(handle_unknown="ignore", max_categories=32)), categorical),
    ])
    cls = ESTIMATORS[model][1 if options["task"] == "classification" else 2]
    kwargs = {"random_state": seed} if model != "knn" else {}
    return make_pipeline(transform, cls(**params, **kwargs))


def _score(metric, y, prediction):
    if metric in ("precision", "recall", "f1"):
        fn = getattr(metrics, f"{metric}_score")
        value = fn(y, prediction, average="macro", zero_division=0)
    elif metric == "rmse":
        value = math.sqrt(metrics.mean_squared_error(y, prediction))
    else:
        fn = {"accuracy": metrics.accuracy_score, "mae": metrics.mean_absolute_error,
              "r2": metrics.r2_score}[metric]
        value = fn(y, prediction)
    if not math.isfinite(value):
        raise ValueError("Score non fini. Vérifiez les données.")
    return float(value)


def _point(index, shape):
    """Decode a Cartesian product index without materializing the product."""
    values = []
    for size in reversed(shape):
        index, digit = divmod(index, size)
        values.append(digit)
    return tuple(reversed(values))


def _neighbors(current, shape, seen, count, rng):
    """Search successive Manhattan shells, shuffling only within a shell."""
    explored = {current}
    layer = [current]
    found = []
    while layer and len(found) < count:
        frontier = []
        for point in layer:
            for axis, size in enumerate(shape):
                for value in (point[axis] - 1, point[axis] + 1):
                    if 0 <= value < size:
                        candidate = point[:axis] + (value,) + point[axis + 1:]
                        if candidate not in explored:
                            explored.add(candidate)
                            frontier.append(candidate)
        rng.shuffle(frontier)
        found.extend(p for p in frontier if p not in seen)
        layer = frontier
    return found[:count]


def _changed(current, candidate):
    return [i for i, value in enumerate(candidate) if value != current[i]]


def _search(options, method, seed, evaluate, progress):
    """Compare on *validation* only. evaluate(params) returns (score, fit time)."""
    rng = random.Random(seed)
    axes = {key: _axis(spec) for key, spec in options["ranges"].items()}
    shape = tuple(map(len, axes.values()))
    size, budget = math.prod(shape), options["budget"]
    direction = -1 if options["metric"] in ("mae", "rmse") else 1
    trials, seen = [], set()
    best = None

    def measure(point, step, blocked=False):
        nonlocal best
        params = {key: values[i] for (key, values), i in zip(axes.items(), point)}
        score, fit_time = evaluate(params)
        improved = best is None or direction * score > direction * best["score"]
        trial = dict(index=len(trials) + 1, params=params, score=score,
                     bestScore=score if improved else best["score"], step=step,
                     selected=False, tabu=blocked, aspiration=blocked and improved,
                     released=False, fitTime=fit_time)
        if improved:
            best = trial
        trials.append(trial)
        seen.add(point)
        return trial

    if method != "tabu":
        # A capped grid uses the midpoint of each equally sized index interval.
        # If budget == size, every grid point is visited in product order.
        indices = (rng.sample(range(size), budget) if method == "random" else
                   ((2 * i + 1) * size // (2 * budget) for i in range(budget)))
        for step, index in enumerate(indices):
            trial = measure(_point(index, shape), step)
            trial["selected"] = True
            progress(trial)
        return trials, best

    current = _point(rng.randrange(size), shape)
    first = measure(current, 0)
    first["selected"] = True
    progress(first)
    memory = {}  # (parameter, previous value) -> last step prohibiting the reversal
    step = 0
    while len(trials) < budget:
        step += 1
        memory = {move: expiry for move, expiry in memory.items() if expiry >= step}
        count = min(options["neighbors"], budget - len(trials))
        candidates = _neighbors(current, shape, seen, count, rng)
        batch = []
        for candidate in candidates:
            expiry = max(memory.get((i, candidate[i]), 0) for i in _changed(current, candidate))
            trial = measure(candidate, step, expiry > 0)
            batch.append((candidate, trial, expiry))
        admissible = [row for row in batch if not row[1]["tabu"] or row[1]["aspiration"]]
        if not admissible:
            # All reversals forbidden. Expire the oldest restrictions first.
            oldest = min(row[2] for row in batch)
            admissible = [row for row in batch if row[2] == oldest]
            memory = {move: expiry for move, expiry in memory.items() if expiry > oldest}
            for _, trial, _ in admissible:
                trial["released"] = True
        chosen, trial, _ = max(admissible, key=lambda row: direction * row[1]["score"])
        trial["selected"] = True
        for i in _changed(current, chosen):
            memory[i, current[i]] = step + options["tenure"]
        current = chosen
        for _, candidate_trial, _ in batch:
            progress(candidate_trial)
    return trials, best


def _split(x, y, seed, stratify):
    dev, test, y_dev, y_test = train_test_split(
        x, y, test_size=0.2, random_state=seed, stratify=y if stratify else None)
    train, val, y_train, y_val = train_test_split(
        dev, y_dev, test_size=0.25, random_state=seed, stratify=y_dev if stratify else None)
    return (train, y_train), (val, y_val), (dev, y_dev), (test, y_test)


def run(config, csv_path=None, on_progress=None, on_model=None, on_check=None):
    """Run paired comparisons; save only the model refitted on train + validation."""
    started = perf_counter()
    options, x, y = _prepare(config, csv_path)
    runs = []
    for repeat in range(1, options["repeats"] + 1):
        seed = options["seed"] + repeat - 1
        train, val, dev, test = _split(x, y, seed, options["task"] == "classification")

        def fit(params, data):
            if on_check is not None:
                on_check()
            pipeline = _pipeline(data[0], options, params, seed)
            start = perf_counter()
            pipeline.fit(*data)
            elapsed = perf_counter() - start
            if on_check is not None:
                on_check()
            return pipeline, elapsed

        def evaluate(params):
            estimator, elapsed = fit(params, train)
            return _score(options["metric"], val[1], estimator.predict(val[0])), elapsed

        for method in options["methods"]:
            def progress(trial):
                if on_progress is not None:
                    on_progress(method, repeat, trial)

            start = perf_counter()
            trials, best = _search(options, method, seed, evaluate, progress)
            final, refit_time = fit(best["params"], dev)
            final_score = _score(options["metric"], test[1], final.predict(test[0]))
            runs.append(dict(method=method, repeat=repeat, seed=seed, trials=trials,
                             best=best, testScore=final_score, elapsed=perf_counter() - start,
                             fitTime=sum(t["fitTime"] for t in trials) + refit_time,
                             refitTime=refit_time))
            if on_model is not None:
                on_model(method, repeat, final)
    return {"runs": runs, "elapsed": perf_counter() - started}
