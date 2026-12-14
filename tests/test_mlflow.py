import sys

import pytest

from mlflow_tracking import export_if_enabled
from server import Workspace


def test_mlflow_optional(tmp_path, monkeypatch, caplog):
    monkeypatch.delenv("TABUTUNE_MLFLOW", raising=False)
    monkeypatch.setitem(sys.modules, "mlflow", None)
    export_if_enabled(tmp_path, {}, {})
    assert not caplog.records
    monkeypatch.setenv("TABUTUNE_MLFLOW", "1")
    export_if_enabled(tmp_path, {}, {})
    assert "Export MLflow impossible" in caplog.text
    assert not list(tmp_path.iterdir())


def test_mlflow_integration(tmp_path, monkeypatch):
    monkeypatch.setenv("MLFLOW_DISABLE_TELEMETRY", "true")
    mlflow = pytest.importorskip("mlflow")
    monkeypatch.setenv("TABUTUNE_MLFLOW", "1")
    workspace = Workspace(tmp_path)
    try:
        for _ in range(2):
            workspace.submit(dict(dataset="iris", model="tree", budget=3, methods=["tabu", "grid"]))
        workspace.pool.shutdown(wait=True)
        assert all(s["status"] == "completed" for s in workspace.summaries())
    finally:
        workspace.close()
    uri = "sqlite:///" + (tmp_path / "mlflow.sqlite3").as_posix()
    client = mlflow.MlflowClient(tracking_uri=uri, registry_uri=uri)
    experiment = client.get_experiment_by_name("TabuTune AI")
    runs = client.search_runs([experiment.experiment_id])
    assert len(runs) == 4
    assert {r.data.params["method"] for r in runs} == {"tabu", "grid"}
    for run in runs:
        assert run.info.status == "FINISHED"
        assert "test" in run.data.metrics
        assert len(client.get_metric_history(run.info.run_id, "validation")) == 3
        names = {a.path for a in client.list_artifacts(run.info.run_id)}
        assert {"config.json", "results.json"} <= names
        assert any(name.endswith(".joblib") for name in names)
