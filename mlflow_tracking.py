"""Optional, local-only MLflow mirror of completed TabuTune runs."""

import logging
import os
import time


def export_if_enabled(root, summary, result):
    if os.getenv("TABUTUNE_MLFLOW") != "1":
        return
    try:
        # No third-party imports or tracking database until explicitly enabled.
        os.environ["MLFLOW_DISABLE_TELEMETRY"] = "true"
        from mlflow import MlflowClient

        root = root.resolve()
        uri = "sqlite:///" + (root / "mlflow.sqlite3").as_posix()
        client = MlflowClient(tracking_uri=uri, registry_uri=uri)
        name = "TabuTune AI"
        artifacts = (root / "mlflow-artifacts").as_uri()
        existing = client.get_experiment_by_name(name)
        if existing and existing.artifact_location.rstrip("/") != artifacts:
            raise ValueError("Le dossier des artefacts MLflow n’est pas celui de ce projet.")
        experiment = existing.experiment_id if existing else client.create_experiment(
            name, artifact_location=artifacts
        )
        for item in result["runs"]:
            _export_run(client, experiment, root, summary, item)
    except Exception:
        logging.exception("Export MLflow impossible. Les résultats locaux restent disponibles.")


def _export_run(client, experiment, root, summary, item):
    from mlflow.entities import Metric, Param

    config = summary["config"]
    method, repeat = item["method"], item["repeat"]
    name = f"{summary['name']} · {method} · {repeat}"
    run = client.create_run(experiment, run_name=name, tags={"tabutune.id": summary["id"]})
    key = run.info.run_id
    try:
        params = {k: v for k, v in config.items() if k not in ("ranges", "methods")}
        params.update(method=method, repeat=repeat, seed=item["seed"])
        params.update({f"best.{k}": v for k, v in item["best"]["params"].items()})
        now = int(time.time() * 1000)
        metrics = [
            Metric(label, float(trial[field]), now, trial["index"])
            for trial in item["trials"]
            for label, field in (("validation", "score"), ("best_validation", "bestScore"),
                                 ("trial_fit_seconds", "fitTime"))
        ]
        for label, field in (("test", "testScore"), ("fit_seconds", "fitTime"), ("seconds", "elapsed")):
            metrics.append(Metric(label, float(item[field]), now, 0))
        client.log_batch(key, metrics=metrics, params=[Param(k, str(v)) for k, v in params.items()])
        client.log_dict(key, config, "config.json")
        client.log_dict(key, item, "results.json")
        path = root / f"{summary['id']}-{method}-{repeat}.joblib"
        client.log_artifact(key, str(path))
    except Exception:
        client.set_terminated(key, "FAILED")
        raise
    client.set_terminated(key, "FINISHED")
