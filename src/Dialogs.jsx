import React, { useState } from 'react'
import {
  Download,
  FileJson,
  Table2,
  Package,
  History,
  Database,
  Upload,
  ChevronRight,
  GitCompareArrows,
  Trash2,
  CircleHelp,
  Box,
} from 'lucide-react'
import {
  Modal,
  IconButton,
  lookup,
  Badge,
  score,
  time,
  methods,
  metrics,
  saveFile,
  num,
  pending,
} from './common'

export function HistoryDialog({ runs, load, remove, close }) {
  const [query, setQuery] = useState('')
  const [confirm, setConfirm] = useState('')
  const visible = runs.filter((r) => r.name.toLowerCase().includes(query.toLowerCase()))
  return (
    <Modal icon={History} title="Expériences" close={close}>
      <div className="stack">
        <input
          placeholder="Rechercher une expérience…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {!visible.length && <p>Aucune expérience trouvée.</p>}
        {visible.map((r) => (
          <div key={r.id} className="item">
            {confirm === r.id ? (
              <>
                <span>Supprimer cette expérience et ses modèles ?</span>
                <button className="btn" onClick={() => setConfirm('')}>
                  Annuler
                </button>
                <button className="btn stop" onClick={() => remove(r.id)}>
                  Supprimer
                </button>
              </>
            ) : (
              <>
                <button className="historyItem" onClick={() => load(r.id)}>
                  <b>{r.name}</b>
                  <span>
                    {new Date(r.created_at).toLocaleString('fr-FR')} ·{' '}
                    {r.config.methods.length > 1 ? 'Comparaison' : methods[r.config.methods[0]]}
                  </span>
                  <span>
                    {metrics[r.config.metric]} · {score(r.bestScore, r.config.metric)}
                  </span>
                </button>
                <Badge value={r.status} />
                {!pending(r) && (
                  <IconButton title="Supprimer" onClick={() => setConfirm(r.id)}>
                    <Trash2 />
                  </IconButton>
                )}
              </>
            )}
          </div>
        ))}
      </div>
    </Modal>
  )
}

export function DataDialog({ catalog, upload, choose, close }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(file) {
    if (busy || !file) return
    setBusy(true)
    try {
      await upload(file)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal icon={Database} title="Jeux de données" close={close}>
      <div className="stack">
        <label
          className="drop"
          onDrop={(e) => {
            e.preventDefault()
            submit(e.dataTransfer.files[0])
          }}
          onDragOver={(e) => e.preventDefault()}
        >
          <Upload size={24} />
          <b>{busy ? 'Import en cours…' : 'Importer un CSV'}</b>
          <span>Déposez un fichier ici ou cliquez pour le choisir</span>
          <input
            type="file"
            accept=".csv"
            disabled={busy}
            onChange={(e) => submit(e.target.files[0])}
          />
        </label>
        <p>
          CSV en UTF-8 avec en-tête, de 10 à 20 000 lignes et de 2 à 100 colonnes, jusqu’à 10 Mo. Le
          fichier reste sur votre ordinateur.
        </p>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {catalog.datasets.map((d) => (
          <button key={d.id} className="item" onClick={() => choose(d)}>
            <Database size={16} />
            <span className="historyItem">
              <b>{d.name}</b>
              <span>
                {num(d.rows)} lignes · {d.columns.length} colonnes ·{' '}
                {d.task === 'regression' ? 'Régression' : 'Classification'}
              </span>
            </span>
            <ChevronRight size={15} />
          </button>
        ))}
      </div>
    </Modal>
  )
}

export function ExportDialog({ run, data, close }) {
  const name = 'tabutune-' + run.id.slice(0, 8)
  function csv() {
    const keys = Object.keys(data.best.params)
    const rows = [
      [
        'method',
        'repeat',
        'index',
        'score',
        'bestScore',
        'fitTime',
        'step',
        'selected',
        'tabu',
        'aspiration',
        'released',
        ...keys,
      ],
    ]
    for (const r of run.result.runs)
      for (const t of r.trials)
        rows.push([
          r.method,
          r.repeat,
          t.index,
          t.score,
          t.bestScore,
          t.fitTime,
          t.step,
          t.selected,
          t.tabu,
          t.aspiration,
          t.released,
          ...keys.map((k) => t.params[k]),
        ])
    saveFile(rows.map((row) => row.join(',')).join('\r\n'), name + '.csv', 'text/csv')
    close()
  }
  return (
    <Modal icon={Download} title="Exporter les résultats" close={close}>
      <div className="stack">
        <button className="item" onClick={csv}>
          <Table2 />
          Tous les essais · CSV
          <Download />
        </button>
        <button
          className="item"
          onClick={() => {
            saveFile(JSON.stringify(run, null, 2), name + '.json')
            close()
          }}
        >
          <FileJson />
          Expérience complète · JSON
          <Download />
        </button>
        <a
          className="item"
          href={'/api/runs/' + run.id + '/model?method=' + data.method + '&repeat=' + data.repeat}
          download
        >
          <Package />
          Modèle entraîné · Joblib
          <Download />
        </a>
        <p>
          Le modèle inclut le prétraitement et les meilleurs paramètres de {methods[data.method]},
          répétition {data.repeat}.
        </p>
      </div>
    </Modal>
  )
}
export function CompareDialog({ close, cfg, catalog, launch, submitting }) {
  const [repeats, setRepeats] = useState(Math.max(3, cfg.repeats))
  return (
    <Modal icon={GitCompareArrows} title="Comparer les méthodes" close={close}>
      <div className="stack">
        <h3>
          {lookup(catalog.models, cfg.model).name} · {lookup(catalog.datasets, cfg.dataset).name}
        </h3>
        <p>
          Tabu Search, Random Search et Grid Search disposent de {cfg.budget} essais chacun, dans la
          limite des combinaisons possibles. Les trois méthodes utilisent le même découpage et la
          même graine à chaque répétition.
        </p>
        <p>
          Si le budget ne couvre pas toute la grille, Grid Search teste des combinaisons réparties à
          intervalles réguliers dans la grille.
        </p>
        <label>
          Répétitions
          <select value={repeats} onChange={(e) => setRepeats(+e.target.value)}>
            {[1, 2, 3, 4, 5].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <button
          className="btn primary"
          disabled={submitting}
          onClick={() => launch({ methods: ['tabu', 'random', 'grid'], repeats })}
        >
          Lancer la comparaison · {3 * cfg.budget * repeats} essais max.
        </button>
      </div>
    </Modal>
  )
}

export function Comparison({ run, index, setIndex }) {
  const { methods: keys, metric, repeats } = run.config
  const all = run.result.runs
  const mean = (arr, f) => arr.reduce((a, r) => a + f(r), 0) / arr.length
  return (
    <div className="panel comparison">
      <header>
        <GitCompareArrows size={16} />
        <h2>Résultats moyens</h2>
        <span>
          {repeats} répétition{repeats > 1 ? 's' : ''}
        </span>
      </header>
      <div className="tableWrap">
        <table>
          <thead>
            <tr>
              <th>Méthode</th>
              <th>Validation</th>
              <th>Test</th>
              <th>Entraînement</th>
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            {keys.map((key) => {
              const arr = all.filter((r) => r.method === key)
              return (
                <tr
                  key={key}
                  className={key === all[index].method ? 'activeRow' : ''}
                  onClick={() =>
                    setIndex(
                      all.findIndex((r) => r.method === key && r.repeat === all[index].repeat),
                    )
                  }
                >
                  <td>
                    <button>{methods[key]}</button>
                  </td>
                  <td>
                    {score(
                      mean(arr, (r) => r.best.score),
                      metric,
                    )}
                  </td>
                  <td>
                    {score(
                      mean(arr, (r) => r.testScore),
                      metric,
                    )}
                  </td>
                  <td>{time(mean(arr, (r) => r.fitTime))}</td>
                  <td>{time(mean(arr, (r) => r.elapsed))}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export function Help({ close, guide }) {
  return (
    <Modal icon={CircleHelp} title="Guide de Tabu AI" close={close}>
      <div className="stack">
        <h3>1. Préparer l’expérience</h3>
        <p>
          Choisissez un jeu de données ou importez un CSV, puis sélectionnez la cible, la tâche et
          le modèle. Réglez les bornes et le nombre d’essais. Les paramètres avancés donnent accès
          au pas, à la mémoire taboue et au nombre de voisins.
        </p>
        <h3>2. Explorer les voisins</h3>
        <p>
          Tabu Search teste des réglages voisins et retient le meilleur déplacement autorisé. La
          mémoire bloque certains retours. Un nouveau record peut lever cette restriction. La
          méthode ne garantit pas l’optimum global.
        </p>
        <h3>3. Interpréter les scores</h3>
        <p>
          Environ 60 % des lignes servent à l’apprentissage et 20 % à la validation. La courbe
          claire indique le meilleur score de validation atteint, la courbe fine le score de chaque
          essai. MAE et RMSE sont à minimiser. Les autres métriques sont à maximiser. Precision,
          Recall et F1 sont des moyennes macro.
        </p>
        <p>
          Les 20 % restants servent au test final, après le choix des paramètres. Comparez les
          méthodes sur plusieurs répétitions. L’historique local enregistre chaque expérience
          automatiquement.
        </p>
        {guide && (
          <button className="btn primary" onClick={guide}>
            <Box size={16} />
            Explorer le parcours en 3D
          </button>
        )}
      </div>
    </Modal>
  )
}
