"""Comparaison appariée locale. Exécuter avec python benchmark.py [--json]."""

import argparse
from itertools import permutations
import json
from pathlib import Path
import platform
import site
from statistics import mean, stdev
import sys

local = Path(__file__).resolve().parent / ".pydeps"
if sys.prefix == sys.base_prefix and local.exists():
    site.addsitedir(str(local))

import numpy
import pandas
import sklearn

import engine


METHODS = ("tabu", "random", "grid")
CASES = [
    dict(dataset="wine", model="tree", metric="accuracy"),
    dict(dataset="diabetes", model="knn", metric="rmse"),
]


def compare():
    records = []
    for case in CASES:
        # Les six ordres permettent à chaque méthode de passer deux fois à chaque position.
        for seed, order in enumerate(permutations(METHODS), start=42):
            config = engine.normalize_config(dict(**case, seed=seed, methods=list(order),
                                                  budget=12, tenure=3, neighbors=4))
            for run in engine.run(config)["runs"]:
                assert len(run["trials"]) == 12
                records.append({
                    **case, "seed": seed, "method": run["method"], "params": run["best"]["params"],
                    "validation": run["best"]["score"], "test": run["testScore"],
                    "fitSeconds": run["fitTime"], "elapsedSeconds": run["elapsed"],
                })
    return records


def summarize(records):
    print("Python", platform.python_version(), platform.system(), platform.machine(),
          "scikit-learn", sklearn.__version__, "NumPy", numpy.__version__, "pandas", pandas.__version__)
    for case in CASES:
        rows = [r for r in records if r["dataset"] == case["dataset"]]
        factor = 100 if case["metric"] == "accuracy" else 1
        print(case["dataset"], case["model"], case["metric"], "(%)" if factor == 100 else "")
        print("Méthode | Validation | Test | Ajustement (ms) | Total (ms)")
        for method in METHODS:
            subset = [row for row in rows if row["method"] == method]

            def score(column):
                values = [row[column] * factor for row in subset]
                return f"{mean(values):.2f} ± {stdev(values):.2f}"

            print(method, score("validation"), score("test"),
                  round(1000 * mean(r["fitSeconds"] for r in subset)),
                  round(1000 * mean(r["elapsedSeconds"] for r in subset)), sep=" | ")
        print("Graine | Test Tabu | Test Random | Test Grid")
        for seed in sorted({r["seed"] for r in rows}):
            tests = {r["method"]: r["test"] * factor for r in rows if r["seed"] == seed}
            print(seed, *(f"{tests[m]:.2f}" for m in METHODS), sep=" | ")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--json", action="store_true", help="Afficher le détail des 36 recherches.")
    if parser.parse_args().json:
        print(json.dumps(compare(), indent=2, allow_nan=False))
    else:
        summarize(compare())
