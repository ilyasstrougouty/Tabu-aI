# Suivi local avec MLflow

TabuTune conserve toujours son historique dans `.tabutune/history.sqlite3`. L’export facultatif crée une copie des nouvelles expériences terminées dans une deuxième base SQLite. Il fonctionne sans serveur MLflow distant.

## Activer l’export

Depuis le dossier du projet, dans l’environnement Python de TabuTune, installez le client et ses dépendances SQLite puis redémarrez l’application. Ces commandes utilisent PowerShell.

```powershell
python -m pip install mlflow-skinny==3.18.1 alembic==1.20.1 sqlalchemy==2.0.49
$env:TABUTUNE_MLFLOW = '1'
python start.py
```

Lancez une nouvelle expérience. L’export démarre après la sauvegarde des résultats dans TabuTune. Les anciennes expériences peuvent être relancées pour obtenir une nouvelle mesure. En cas d’erreur d’export, consultez le terminal du serveur. L’historique TabuTune reste disponible.

### Variante Docker

Avec Docker, activez le client à la construction puis l’export au démarrage.

```powershell
docker build --build-arg WITH_MLFLOW=1 -t tabutune .
docker run --rm -p 127.0.0.1:8096:8096 -v tabutune-data:/data -e TABUTUNE_MLFLOW=1 tabutune
```

Le volume `tabutune-data` conserve les deux bases. Pour consulter ces données depuis un autre conteneur MLflow, montez le même volume sous `/data` et utilisez `sqlite:////data/mlflow.sqlite3`.

## Consulter les résultats

Dans un second terminal, depuis le même dossier, utilisez la version complète de MLflow pour ouvrir son interface locale.

```powershell
python -m pip install mlflow==3.18.1
$env:MLFLOW_DISABLE_TELEMETRY = 'true'
mlflow server --host 127.0.0.1 --port 5000 --backend-store-uri sqlite:///.tabutune/mlflow.sqlite3
```

Ouvrez [MLflow](http://127.0.0.1:5000) et choisissez **TabuTune AI**. Chaque paire méthode et répétition correspond à une exécution. Le tag `tabutune.id` réunit les exécutions de la même expérience.

| Valeur | Interprétation |
| --- | --- |
| `validation`, `best_validation` | Score de validation de chaque essai et meilleur score cumulé |
| `test` | Score final sur les données réservées au test |
| `trial_fit_seconds`, `fit_seconds`, `seconds` | Temps par entraînement, temps cumulé d’entraînement avec réajustement, durée de la recherche avec évaluation finale |
| `best.*` | Paramètres de la meilleure configuration de validation |
| `config.json`, `results.json`, `*.joblib` | Configuration, historique des essais et pipeline réentraîné |

Les fichiers sont dans `.tabutune/mlflow-artifacts/`. Si vous avez défini `TABUTUNE_DATA_DIR`, adaptez le chemin de la base et celui des fichiers. Le CSV original reste dans TabuTune. Un modèle peut contenir des données d’entraînement, notamment avec les plus proches voisins. Gardez le dossier privé.

Pour arrêter les prochains exports, relancez TabuTune sans la variable `TABUTUNE_MLFLOW`. Supprimer une expérience de TabuTune conserve la copie MLflow. Gérez les deux historiques séparément.

Le [client Python de MLflow](https://mlflow.org/docs/latest/api_reference/python_api/mlflow.client.html) gère les mesures et les fichiers. Les options de lancement sont décrites dans le [guide de la ligne de commande](https://mlflow.org/docs/latest/api_reference/cli.html).
