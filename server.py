"""TabuTune local API. Run a single Uvicorn worker per data directory."""

import json
import logging
import os
import sqlite3
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from copy import deepcopy
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

import joblib
from fastapi import FastAPI, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

import engine
from mlflow_tracking import export_if_enabled

ROOT = Path(__file__).resolve().parent
MAX_CSV = 10 * 1024 * 1024
DEMO = {
    "name": "Random Forest · Digits",
    "dataset": "digits",
    "target": "target",
    "task": "classification",
    "model": "forest",
    "metric": "accuracy",
    "methods": ["tabu"],
    "budget": 36,
    "repeats": 1,
    "seed": 849,
    "neighbors": 4,
    "tenure": 3,
    "ranges": {},
}


class Cancelled(Exception):
    pass


class Workspace:
    """Keep trial updates in memory. Commit full results only once per job."""

    def __init__(self, root: Path):
        self.root = root
        root.mkdir(parents=True, exist_ok=True)
        self.lock = threading.RLock()
        self.pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="tabutune")
        self.active = {}
        self.catalog = engine.catalog()
        self.db = sqlite3.connect(root / "history.sqlite3", check_same_thread=False)
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS datasets(id TEXT PRIMARY KEY, metadata TEXT);
            CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY, summary TEXT, result TEXT);
        """)
        with self.db:
            for summary in self.summaries():
                if summary["status"] in ("running", "queued"):
                    summary.update(status="failed", error="Le serveur a été arrêté pendant le calcul.")
                    self.save(summary)
                    self.remove_models(summary["id"])

    def close(self):
        with self.lock:
            for state in self.active.values():
                state["cancel"].set()
        self.pool.shutdown(wait=True)
        self.db.close()

    def datasets(self):
        with self.lock:
            rows = self.db.execute("SELECT metadata FROM datasets ORDER BY rowid DESC")
            return self.catalog["datasets"] + [json.loads(row[0]) for row in rows]

    def upload(self, file):
        name = Path(file.filename or "").name
        if not name.lower().endswith(".csv"):
            raise HTTPException(422, "Choisissez un fichier CSV.")
        data = file.file.read(MAX_CSV + 1)
        if len(data) > MAX_CSV:
            raise HTTPException(413, "Le fichier dépasse la limite de 10 Mo.")
        if not data:
            raise HTTPException(422, "Le fichier CSV est vide.")
        dataset_id = uuid4().hex
        path = self.root / f"{dataset_id}.csv"
        try:
            path.write_bytes(data)
            metadata = engine.inspect_csv(path, dataset_id, name)
            with self.lock, self.db:
                self.db.execute("INSERT INTO datasets VALUES (?, ?)", (dataset_id, json.dumps(metadata)))
            return metadata
        except Exception:
            path.unlink(missing_ok=True)
            raise

    def save(self, summary, result=None):
        with self.db:
            self.db.execute(
                """INSERT INTO runs VALUES (?,?,?) ON CONFLICT(id)
                   DO UPDATE SET summary=excluded.summary, result=excluded.result""",
                (summary["id"], json.dumps(summary, allow_nan=False), json.dumps(result, allow_nan=False)),
            )

    def summaries(self):
        with self.lock:
            rows = self.db.execute("SELECT id, summary FROM runs ORDER BY rowid DESC")
            return [
                deepcopy(self.active[key]["summary"]) if key in self.active else json.loads(summary)
                for key, summary in rows
            ]

    def detail(self, key):
        with self.lock:
            if key in self.active:
                state = self.active[key]
                return dict(deepcopy(state["summary"]), live=deepcopy(state["live"]), result=None)
            row = self.db.execute("SELECT summary, result FROM runs WHERE id=?", (key,)).fetchone()
        if row is None:
            raise HTTPException(404, "Expérience introuvable.")
        return dict(json.loads(row[0]), result=json.loads(row[1]), live=[])

    def submit(self, payload):
        name = payload.get("name", "")
        if not isinstance(name, str) or len(name.strip()) > 120:
            raise HTTPException(422, "Le nom doit comporter au maximum 120 caractères.")
        dataset = next((d for d in self.datasets() if d["id"] == payload.get("dataset")), None)
        if dataset is None:
            raise HTTPException(422, "Jeu de données introuvable.")
        builtin = dataset in self.catalog["datasets"]
        csv_path = None if builtin else self.root / (dataset["id"] + ".csv")
        config = engine.normalize_config({k: v for k, v in payload.items() if k != "name"}, csv_path)
        key = uuid4().hex
        model = next(m["name"] for m in self.catalog["models"] if m["id"] == config["model"])
        summary = {
            "id": key,
            "name": name.strip() or f"{model} · {dataset['name']}"[:120],
            "status": "queued",
            "created_at": datetime.now(timezone.utc).isoformat(),
            "config": config,
            "progress": 0,
            "completedTrials": 0,
            "bestScore": None,
            "elapsed": 0,
            "error": None,
        }
        with self.lock:
            self.save(summary)
            self.active[key] = {"summary": summary, "live": [], "cancel": threading.Event()}
            self.pool.submit(self.execute, key, csv_path)
            return self.detail(key)

    def execute(self, key, csv_path):
        with self.lock:
            if key not in self.active:  # Cancelled before the worker started.
                return
            state = self.active[key]
            summary = state["summary"]
            summary["status"] = "running"
        config = summary["config"]
        total = config["budget"] * config["repeats"] * len(config["methods"])
        choose = min if config["metric"] in ("mae", "rmse") else max
        start = time.monotonic()

        def check_cancelled():
            if state["cancel"].is_set():
                raise Cancelled

        def progress(method, repeat, trial):
            with self.lock:
                check_cancelled()
                state["live"].append({"method": method, "repeat": repeat, "trial": trial.copy()})
                n = len(state["live"])
                score = summary["bestScore"]
                summary.update(
                    progress=min(n / total, 0.999),
                    completedTrials=n,
                    elapsed=time.monotonic() - start,
                    bestScore=trial["score"] if score is None else choose(score, trial["score"]),
                )

        def save_model(method, repeat, model):
            check_cancelled()
            joblib.dump(model, self.root / f"{key}-{method}-{repeat}.joblib", compress=3)

        result = None
        error = None
        try:
            result = engine.run(config, csv_path, on_progress=progress, on_model=save_model,
                                on_check=check_cancelled)
            json.dumps(result, allow_nan=False)
        except Cancelled:
            pass
        except ValueError as exc:
            error = str(exc)
        except Exception:
            logging.exception("Experiment %s failed", key)
            error = "Échec de l’entraînement. Vérifiez les données et les paramètres."

        with self.lock:
            summary["elapsed"] = time.monotonic() - start
            if state["cancel"].is_set() or error is not None:
                result = None
                self.remove_models(key)
                summary.update(status="cancelled" if state["cancel"].is_set() else "failed", error=error)
            else:
                summary.update(status="completed", progress=1, elapsed=result["elapsed"])
            self.save(summary, result)
            del self.active[key]

        if result is not None:
            export_if_enabled(self.root, summary, result)

    def cancel(self, key):
        with self.lock:
            if key in self.active:
                state = self.active[key]
                state["cancel"].set()
                if state["summary"]["status"] == "queued":
                    state["summary"]["status"] = "cancelled"
                    self.save(state["summary"])
                    del self.active[key]
            return self.detail(key)

    def remove_models(self, key):
        for path in self.root.glob(f"{key}-*.joblib"):
            path.unlink(missing_ok=True)

    def delete(self, key):
        with self.lock, self.db:
            if key in self.active:
                raise HTTPException(409, "Arrêtez d’abord cette expérience.")
            if not self.db.execute("DELETE FROM runs WHERE id=?", (key,)).rowcount:
                raise HTTPException(404, "Expérience introuvable.")
            self.remove_models(key)

    def model(self, key, method, repeat):
        run = self.detail(key)
        methods = run["config"]["methods"]
        method = method or methods[0]
        if run["status"] != "completed" or method not in methods:
            raise HTTPException(404, "Modèle indisponible.")
        path = self.root / f"{key}-{method}-{repeat}.joblib"
        if not path.is_file():
            raise HTTPException(404, "Modèle indisponible.")
        return FileResponse(path, filename=f"tabutune-{key[:8]}-{method}-{repeat}.joblib")


def create_app(data_dir=None, seed_demo=True):
    root = Path(data_dir or os.getenv("TABUTUNE_DATA_DIR") or ROOT / ".tabutune")

    @asynccontextmanager
    async def lifespan(app):
        workspace = Workspace(root)
        app.state.workspace = workspace
        try:
            with workspace.lock:
                if seed_demo and not workspace.db.execute("PRAGMA user_version").fetchone()[0]:
                    if not workspace.summaries():
                        workspace.submit(DEMO)
                    workspace.db.execute("PRAGMA user_version = 1")
            yield
        finally:
            workspace.close()

    app = FastAPI(title="TabuTune AI", lifespan=lifespan)

    @app.get("/api/bootstrap")
    def bootstrap():
        workspace = app.state.workspace
        return dict(workspace.catalog, datasets=workspace.datasets(), runs=workspace.summaries())

    @app.post("/api/datasets", status_code=201)
    def upload(file: UploadFile):
        try:
            return app.state.workspace.upload(file)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc

    @app.get("/api/runs")
    def list_runs():
        return app.state.workspace.summaries()

    @app.post("/api/runs", status_code=202)
    def submit(payload: dict):
        try:
            return app.state.workspace.submit(payload)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc

    @app.get("/api/runs/{key}")
    def detail(key: str):
        return app.state.workspace.detail(key)

    @app.post("/api/runs/{key}/cancel")
    def cancel(key: str):
        return app.state.workspace.cancel(key)

    @app.delete("/api/runs/{key}", status_code=204)
    def delete(key: str):
        app.state.workspace.delete(key)

    @app.get("/api/runs/{key}/model")
    def download_model(key: str, method: str | None = None, repeat: int = 1):
        return app.state.workspace.model(key, method, repeat)

    if (ROOT / "dist").is_dir():
        app.mount("/", StaticFiles(directory=ROOT / "dist", html=True))
    return app


app = create_app()
