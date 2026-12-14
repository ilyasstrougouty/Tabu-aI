# Comparaison de trois recherches à budget égal

**Sur Wine, Tabu Search et Random Search obtiennent des résultats proches. Sur Diabetes, la grille partielle donne la plus faible erreur moyenne.** Les six découpages de chaque jeu donnent une indication de la variabilité. Ils ne suffisent pas pour établir un classement général.

## Résultats sur des données réservées

Les scores indiquent la moyenne et l’écart-type d’échantillon sur six répétitions. La validation sert à choisir les paramètres. Le test évalue ensuite le modèle réentraîné. Les temps moyens par recherche incluent ce dernier entraînement.

### Wine · arbre de décision · taux de bonnes prédictions

Les scores sont en pourcentage. Plus le score est élevé, mieux le modèle classe les observations.

| Méthode | Validation (%) | Test (%) | Entraînement | Durée totale |
|---|---:|---:|---:|---:|
| Tabu Search | 86,11 ± 5,83 | 92,59 ± 3,36 | 240 ms | 412 ms |
| Random Search | 87,96 ± 5,17 | 92,13 ± 2,09 | 281 ms | 511 ms |
| Grid Search | 88,43 ± 4,09 | 88,89 ± 3,93 | 257 ms | 455 ms |

Tabu dépasse Random sur deux découpages, fait jeu égal sur trois et finit derrière sur un. Leur écart moyen de 0,46 point correspond à une seule prédiction correcte de différence sur les six jeux de test de 36 observations chacun. Ces jeux se recouvrent.

### Diabetes · k plus proches voisins · RMSE

La racine de l’erreur quadratique moyenne (RMSE) s’exprime dans l’unité de la cible. Une valeur plus basse indique une meilleure prédiction.

| Méthode | Validation | Test | Entraînement | Durée totale |
|---|---:|---:|---:|---:|
| Tabu Search | 57,37 ± 3,79 | 59,19 ± 4,41 | 215 ms | 398 ms |
| Random Search | 56,72 ± 3,24 | 57,28 ± 4,11 | 218 ms | 407 ms |
| Grid Search | 56,33 ± 3,16 | 56,86 ± 3,57 | 275 ms | 490 ms |

La grille obtient une erreur plus faible que Tabu sur cinq découpages sur six. L’écart moyen atteint 2,33 unités, avec 92 ms de calcul supplémentaires sur cette machine. Les temps varient avec la charge et le matériel.

## Protocole

- Chacune des trois méthodes évalue **12 configurations distinctes** par découpage. Au total, 36 recherches représentent 432 essais et 36 réentraînements.
- Les graines 42 à 47 déterminent six découpages. Pour chaque graine, les trois méthodes partagent les mêmes observations d’entraînement, de validation et de test. L’ordre des méthodes parcourt les six permutations possibles.
- Wine compte 178 lignes, dont 106 pour l’entraînement, 36 pour la validation et 36 pour le test, avec stratification par classe. Diabetes compte 442 lignes réparties en 264, 89 et 89 observations.
- Chaque essai ajuste le prétraitement sur les données d’entraînement, avec standardisation pour les k plus proches voisins. Seule la validation détermine le meilleur essai. Le moteur réentraîne sa configuration sur les observations d’entraînement et de validation réunies avant l’évaluation finale.
- Pour Wine, la grille contient 10 164 combinaisons. La profondeur varie de 2 à 15, le minimum de points par division de 2 à 12, le minimum par feuille de 1 à 6 et `ccp_alpha` de 0 à 0,01 par pas de 0,001. Pour Diabetes, les 30 combinaisons associent 1 à 15 voisins et une puissance de distance de 1 ou 2.
- Tabu part d’un point aléatoire, puis évalue jusqu’à quatre voisins inédits par étape. Un retour à une ancienne valeur reste interdit pendant trois étapes, sauf si le mouvement améliore le meilleur score global. Si tous les mouvements sont bloqués, les restrictions les plus anciennes sont levées en premier.
- Random tire sans remise. La grille partielle retient le milieu de 12 intervalles de l’énumération cartésienne. Cet échantillonnage dépend de l’ordre des axes. Sur Wine, les 12 points ont le même `ccp_alpha` de 0,005. Une grille exhaustive donnerait une comparaison différente et dépasserait le budget.
- Le temps d’entraînement cumule les ajustements des chaînes de traitement. La durée totale inclut également l’exploration, les prédictions et les scores. Elle exclut le chargement des données, le découpage et toute écriture de modèle.

## Reproduction et limites

Après installation des dépendances Python, exécuter depuis la racine du projet

```sh
python benchmark.py
python benchmark.py --json
```

La première commande affiche les moyennes et les tests par graine. La seconde relance les calculs et produit les paramètres gagnants, les scores et les durées de chaque recherche. Ces commandes fonctionnent sans lancer le serveur et sans modifier son historique.

Mesures réalisées sous Windows AMD64 avec Python 3.11.9, scikit-learn 1.6.1, NumPy 2.2.6 et pandas 3.0.3. Les résultats portent sur deux petits jeux et un modèle différent par jeu. Ils ne permettent pas d’isoler l’effet du modèle ou de conclure à la supériorité d’une méthode. Une étude plus large pourrait croiser chaque jeu avec plusieurs modèles et faire varier le budget, la durée taboue et la taille du voisinage.

La démonstration initiale de l’interface utilise Random Forest sur Wine avec la graine 849, choisie pour rendre visibles plusieurs améliorations successives. Elle est exclue de ces mesures.
