import io
import threading
import time

import joblib
import pytest
from fastapi.testclient import TestClient

import engine
from server import DEMO, create_app


SIMPLE = dict(DEMO, model="tree", ranges={}, budget=4)


@pytest.fixture(autouse=True)
def isolate_tracking(monkeypatch):
    monkeypatch.delenv("TABUTUNE_MLFLOW", raising=False)


def client_for(directory):
    return TestClient(create_app(directory, seed_demo=False))


def wait_for_run(client, key):
    timeout = time.monotonic() + 30
    while time.monotonic() < timeout:
        record = client.get(f"/api/runs/{key}").json()
        if record["status"] not in ("queued", "running"):
            return record
        time.sleep(0.03)
    pytest.fail("Run did not finish within 30 seconds")


def submit(client, config):
    response = client.post("/api/runs", json=config)
    assert response.status_code == 202, response.text
    return response.json()["id"]


def test_upload_compare_restore_and_delete(tmp_path):
    csv = "value,group,target\n" + "".join(
        f"{i},g{i % 3},{i % 2}\n" for i in range(80)
    )
    with client_for(tmp_path) as client:
        assert client.get("/api/bootstrap").json()["runs"] == []
        response = client.post("/api/datasets", files={"file": ("example.csv", csv)})
        assert response.status_code == 201, response.text
        dataset = response.json()
        assert dataset["rows"] == 80
        assert dataset["columns"] == ["value", "group", "target"]
        config = dict(SIMPLE, dataset=dataset["id"], methods=["tabu", "random", "grid"])
        key = submit(client, config)
        run = wait_for_run(client, key)
        assert run["status"] == "completed", run["error"]
        assert run["progress"] == 1
        assert run["completedTrials"] == 12
        assert run["elapsed"] > 0
        assert run["bestScore"] == max(r["best"]["score"] for r in run["result"]["runs"])

    with client_for(tmp_path) as client:
        data = client.get("/api/bootstrap").json()
        assert dataset in data["datasets"]
        assert data["runs"][0]["id"] == key
        assert "result" not in data["runs"][0]
        route = f"/api/runs/{key}"
        assert client.get(route).json() == run
        model = client.get(route + "/model?method=grid&repeat=1")
        assert model.status_code == 200
        assert hasattr(joblib.load(io.BytesIO(model.content)), "predict")
        assert client.get(route + "/model?method=other").status_code == 404
        rerun = wait_for_run(client, submit(client, run["config"]))
        assert rerun["bestScore"] == run["bestScore"]
        assert client.delete(route).status_code == 204
        assert not list(tmp_path.glob(f"{key}-*.joblib"))
        assert client.get(route).status_code == 404
        assert client.delete(route).status_code == 404


def test_queued_and_active_cancellation(tmp_path, monkeypatch):
    started, release = threading.Event(), threading.Event()

    def paused(config, csv_path, on_progress, on_model, on_check):
        on_progress("tabu", 1, {"score": 0.5})
        started.set()
        assert release.wait(10)
        on_check()
        raise AssertionError("A cancelled run should stop on the next evaluation")

    monkeypatch.setattr(engine, "run", paused)
    with client_for(tmp_path) as client:
        try:
            first = submit(client, SIMPLE)
            assert started.wait(10)
            second = submit(client, SIMPLE)
            detail = client.get(f"/api/runs/{first}").json()
            assert detail["status"] == "running"
            assert detail["live"][0]["trial"]["score"] == 0.5
            assert detail["progress"] == 0.25
            assert client.delete(f"/api/runs/{first}").status_code == 409
            assert client.post(f"/api/runs/{second}/cancel").json()["status"] == "cancelled"
            client.post(f"/api/runs/{first}/cancel").raise_for_status()
        finally:
            release.set()
        assert wait_for_run(client, first)["status"] == "cancelled"
        assert client.get(f"/api/runs/{first}/model").status_code == 404


def test_invalid_files_and_inputs(tmp_path):
    with client_for(tmp_path) as client:
        for name, content in [("data.xls", "not csv"), ("data.csv", ""), ("bad.csv", "one\n1")]:
            response = client.post("/api/datasets", files={"file": (name, content)})
            assert response.status_code == 422
        assert not list(tmp_path.glob("*.csv"))
        for params in [{"dataset": "../"}, {"metric": "rmse"}, {"budget": 0}, {"model": "bad"}]:
            response = client.post("/api/runs", json={**SIMPLE, **params})
            assert response.status_code == 422, response.text
            assert isinstance(response.json()["detail"], str)
        assert client.get("/api/runs").json() == []


def test_failure_does_not_block_next_experiment(tmp_path, monkeypatch):
    def fail(*args, **kwargs):
        raise ValueError("Test d’erreur")

    with client_for(tmp_path) as client:
        with monkeypatch.context() as m:
            m.setattr(engine, "run", fail)
            run = wait_for_run(client, submit(client, SIMPLE))
            assert run["status"] == "failed"
            assert run["error"] == "Test d’erreur"
        assert wait_for_run(client, submit(client, SIMPLE))["status"] == "completed"


def test_sample_is_trained_only_once(tmp_path, monkeypatch):
    monkeypatch.setattr("server.DEMO", SIMPLE)
    with TestClient(create_app(tmp_path)) as client:
        key = client.get("/api/bootstrap").json()["runs"][0]["id"]
        assert wait_for_run(client, key)["status"] == "completed"
        client.delete(f"/api/runs/{key}").raise_for_status()
    with TestClient(create_app(tmp_path)) as client:
        assert client.get("/api/runs").json() == []
