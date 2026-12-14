# Tabu AI

Tabu AI permet de régler les hyperparamètres d’un modèle, de suivre la **recherche tabou en 3D** et de comparer ses résultats à ceux d’une recherche aléatoire ou sur grille, à budget égal.

[![Démonstration de Tabu AI sur Digits. En 36 essais, la proportion de chiffres bien classés en validation passe de 72,50 % à 96,39 %. Le score du test final est de 98,33 %.](docs/media/tabu-ai.gif)](https://raw.githubusercontent.com/ilyasstrougouty/Tabu-aI/main/Tabu-AI-10s.mp4)

[Vidéo avec son (MP4, 10 s, 1080p)](https://raw.githubusercontent.com/ilyasstrougouty/Tabu-aI/main/Tabu-AI-10s.mp4) · [Installation](#réinstaller-depuis-les-sources) · [Première expérience](#faire-une-expérience) · [Lecture des scores](#interpréter-les-scores)

Projet académique du module d’optimisation combinatoire et heuristique, réalisé par **Ilyass Trougouty**, **Aymane Ouabdelmoumen**, **Amine Oubouisk**, **Maafi Mouad** et **Abdallah Hamzane**.

## Déployer sur Render et Vercel

1. Sur Render, créez un service Web Docker à la racine du dépôt. Définissez `PORT=8096`, gardez une seule instance et montez un disque persistant sur `/data` pour conserver les fichiers et la base SQLite. Le disque nécessite une offre payante.
2. Vérifiez que `/api/bootstrap` sur le domaine Render renvoie du JSON. Le conteneur sert aussi l’interface complète.
3. Sur Vercel, importez le dépôt à la racine avec le préréglage Vite. Le fichier `vercel.json` redirige les requêtes de l’API vers `https://tabu-ai.onrender.com`. Si le domaine Render change, modifiez la destination dans ce fichier et redéployez.
4. Vérifiez que `/api/bootstrap` sur le domaine Vercel renvoie aussi du JSON.

**Accès partagé** — L’application ne demande aucune authentification. Protégez les deux domaines avant de partager des données ou d’ouvrir le service au public. Les visiteurs peuvent lancer des calculs et supprimer des expériences.

## Lancer sur cette machine

Après avoir cloné le dépôt, suivez les [étapes d’installation](#réinstaller-depuis-les-sources) pour compiler l’interface et démarrer le serveur. Ouvrez ensuite [Tabu AI](http://127.0.0.1:8096). Pour les lancements suivants, exécutez `.\.venv\Scripts\python.exe start.py` sous Windows. La documentation interactive de l’API est disponible sur [Swagger UI](http://127.0.0.1:8096/docs).

Sur la page d’accueil, cliquez sur **Explorer le projet** pour accéder au [tableau de bord](http://127.0.0.1:8096/#experience). Cliquez sur le logo Tabu AI pour revenir à la présentation. Le relief animé de l’accueil illustre la recherche et ne représente pas les résultats d’une expérience.

Au premier démarrage, Tabu AI entraîne un Random Forest sur **Digits**, un jeu de 1 797 images de chiffres manuscrits réparties en dix classes. Pour la régression, sélectionnez **Friedman 1 (synthétique)**. Sa cible dépend de cinq variables sur dix, avec des interactions non linéaires et du bruit. Les deux exemples fonctionnent hors ligne. Iris, Wine et Diabetes restent disponibles.

Avec les paramètres par défaut (36 essais, graine 849), la précision globale sur Digits passe de 72,50 % à 96,39 % en validation. Sur Friedman 1, la RMSE passe de 3,445 à 2,132. Le gain affiché se mesure depuis le premier essai, qui démarre ici avec une profondeur maximale de 2. Il dépend du point de départ. Le test final porte sur des données distinctes et peut évoluer différemment. Pour vérifier la stabilité, changez la graine ou augmentez les répétitions dans les paramètres avancés.

## Faire une expérience

1. Sélectionnez un exemple ou importez un CSV UTF-8 de 10 Mo au maximum. Il doit contenir un en-tête, entre 10 et 20 000 lignes et de 2 à 100 colonnes. Les séparateurs acceptés sont la virgule, le point-virgule, la tabulation et la barre verticale.
2. Vérifiez la cible et la tâche suggérées. Pour la classification, prévoyez au moins deux classes et cinq observations par classe. Pour la régression, choisissez une variable numérique non constante. La cible doit être complète. Retirez les identifiants inutiles et les colonnes qui révèlent déjà la réponse.
3. Choisissez Random Forest, Decision Tree ou K-Nearest Neighbors. Réglez la métrique, les bornes et le budget. Des bornes identiques fixent un paramètre. Les paramètres avancés permettent de modifier le pas, la graine, les répétitions, la durée des interdictions et le nombre de voisins.
4. Lancez la recherche. L’application enregistre le résultat et le pipeline entraîné. **Historique** rouvre une expérience. Relancer crée une nouvelle entrée. **Exporter** propose un CSV des essais, un JSON complet et un fichier Joblib pour la méthode et la répétition affichées.
5. Utilisez **Comparer** pour exécuter les trois méthodes sur les mêmes partitions à chaque répétition. Le budget s’applique par méthode et par répétition, dans la limite du nombre de combinaisons distinctes. Si la grille est plus grande, Grid Search en prend un sous-ensemble régulièrement espacé selon l’ordre cartésien.

### Lire la 3D

Dès le lancement, le bouton indique **Recherche en cours**. Le premier essai sert de référence. Seuls les chiffres qui changent lors d’un nouveau record de validation s’animent. Si plusieurs essais arrivent ensemble, le tableau affiche directement le meilleur du groupe ou conserve le record précédent. À la fin du calcul, la cellule gagnante apparaît en vert menthe. Le réglage système de réduction des animations conserve ces indications sans mouvement.

Le relief utilise WebGL 2 si le navigateur le permet. Un rendu Canvas prend le relais en cas d’indisponibilité. La résolution reste identique pendant la rotation et au repos.

**Schéma** montre un relief pédagogique. Les hauteurs et les positions y sont illustratives. L’ordre, les paramètres, les scores et les décisions proviennent des essais enregistrés. **Mesures** place les points selon les deux premiers hyperparamètres et le score réel. Les autres dimensions restent visibles au survol. Des points peuvent se superposer.

Faites glisser le graphique pour tourner, utilisez la molette ou les boutons pour zoomer. La barre de lecture permet d’avancer essai par essai. **Comprendre la 3D** explique le choix du voisin, les mouvements bloqués et les dérogations. Cliquez sur une ligne de l’historique pour examiner une décision.

### Interpréter les scores

Le découpage réserve environ 60 % des observations à l’apprentissage, 20 % à la validation et 20 % au test. Les transformations sont ajustées sur l’entraînement seul pendant la recherche. Le meilleur réglage de validation est ensuite réentraîné sur les deux premières partitions. Le test final reste isolé du choix des paramètres. La courbe claire montre le record de validation et la ligne fine chaque essai.

Accuracy, Precision, Recall, F1 et R² sont à maximiser. Precision, Recall et F1 utilisent la moyenne macro. MAE et RMSE sont à minimiser. Les résultats ne garantissent pas l’optimum global. Un découpage aléatoire convient mal aux séries temporelles et aux données regroupées par individu.

### Données locales

Chaque installation conserve les CSV, les modèles et la base SQLite dans `.tabutune`. La variable `TABUTUNE_DATA_DIR` permet de déplacer ce répertoire. Supprimer une expérience retire son historique et ses modèles locaux. Les CSV importés restent disponibles. Protégez ces fichiers et ne chargez que des modèles Joblib de confiance. [Le suivi MLflow](MLFLOW.md) est facultatif et désactivé par défaut.

## Réinstaller depuis les sources

Environnement testé avec Python 3.11 et Node.js 22.19 sous Windows. Depuis PowerShell, dans le dossier décompressé, les commandes suivantes créent un environnement isolé et reconstruisent l’interface.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
npm ci
npm run build
.\.venv\Scripts\python.exe start.py
```

En développement, `npm run dev` lance Vite avec un proxy vers l’API sur le port 8096. Un seul processus serveur doit utiliser le même répertoire de données. Les expériences sont mises en file et les entraînements s’exécutent en série. L’arrêt du serveur interrompt les travaux en cours.

## Vérifier

```powershell
.\.venv\Scripts\python.exe -m pytest -q
$env:PYTHON = (Resolve-Path .\.venv\Scripts\python.exe).Path
npm test
.\.venv\Scripts\python.exe benchmark.py
```

Les tests d’interface utilisent Chrome installé localement et une base temporaire. Exécutez `npm run build` après une modification du frontend. Le test d’intégration MLflow requiert les dépendances facultatives. La commande `python benchmark.py --json` donne le détail des 432 essais agrégés par recherche.

## Conteneur local

```powershell
docker build -t tabutune .
docker run --rm -p 127.0.0.1:8096:8096 -v tabutune-data:/data tabutune
```

L’application est destinée à un usage local. Elle ne fournit pas d’authentification multiutilisateur, de déploiement automatique des modèles ou de suivi matériel GPU.

## Crédits visuels

L’interface reprend les panneaux côte à côte de [GitButler Desktop](https://gitbutler.com/desktop) et la [palette de Sequence publiée par Refero](https://styles.refero.design/style/5b188bcc-95f6-45b4-b0af-1c78e2ef05f2).
