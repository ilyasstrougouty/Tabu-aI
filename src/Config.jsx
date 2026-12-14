import React, { useState } from 'react'
import {
  SlidersHorizontal,
  RotateCcw,
  Database,
  Upload,
  ChevronDown,
  Boxes,
  Crosshair,
  Play,
  ChevronsLeft,
  ChevronRight,
  Settings2,
  LoaderCircle,
} from 'lucide-react'
import {
  defaultRanges,
  metrics,
  lookup,
  IconButton,
  pending,
  methods,
  Modal,
  taskHint,
  taskName,
  taskReason,
} from './common'

function Select({ label, icon: Icon, value, onChange, items, children, hint }) {
  return (
    <div className="field">
      <label>
        {label}
        {hint}
      </label>
      <div className="inline">
        <div className="select">
          {Icon && <Icon size={15} />}
          <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
            {items.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          <ChevronDown className="down" size={14} />
        </div>
        {children}
      </div>
    </div>
  )
}
function NumberInput({ value, update, label, min, max, step = 1 }) {
  return (
    <input
      type="number"
      aria-label={label}
      required
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => update(e.target.value === '' ? '' : Number(e.target.value))}
    />
  )
}

export function Config({
  catalog,
  cfg,
  setCfg,
  run,
  launch,
  reset,
  openUpload,
  close,
  submitting,
}) {
  const [advanced, setAdvanced] = useState(false)
  const busy = submitting || pending(run)
  const model = lookup(catalog.models, cfg.model),
    dataset = lookup(catalog.datasets, cfg.dataset)
  const patch = (v) => setCfg((prev) => ({ ...prev, ...v }))
  const task = (value) => ({
    task: value,
    metric: value === 'classification' ? 'accuracy' : 'rmse',
  })
  const changeDataset = (id) => {
    const d = lookup(catalog.datasets, id)
    const name = cfg.name === `${model.name} · ${dataset.name}` ? '' : cfg.name
    patch({ dataset: id, target: d.target, name, ...task(d.task) })
  }
  const updateRange = (key, part, n) =>
    patch({ ranges: { ...cfg.ranges, [key]: { ...cfg.ranges[key], [part]: n } } })
  const numField = (key, label, min, max) => (
    <div className="field">
      <label>{label}</label>
      <NumberInput
        label={label}
        value={cfg[key]}
        min={min}
        max={max}
        update={(x) => patch({ [key]: x })}
      />
    </div>
  )
  const builtIn = Boolean(taskReason[dataset.id])
  const recommended = taskHint(dataset, cfg.target)
  return (
    <form
      className="config"
      onSubmit={(e) => {
        e.preventDefault()
        launch()
      }}
    >
      <header>
        <SlidersHorizontal size={16} />
        <h2>Configuration</h2>
        <IconButton title="Réinitialiser" onClick={reset}>
          <RotateCcw />
        </IconButton>
        <IconButton title="Réduire le panneau" className="closeConfig" onClick={close}>
          <ChevronsLeft />
        </IconButton>
      </header>
      <div className="configScroll">
        <div className="group">
          <Select
            label="Jeu de données"
            hint={
              <span
                className="taskHint"
                title={taskReason[dataset.id] || 'Estimation pour la colonne cible par défaut'}
              >
                {recommended
                  ? taskName(recommended) + ' ' + (builtIn ? 'recommandée' : 'suggérée')
                  : 'Tâche à vérifier'}
              </span>
            }
            icon={Database}
            items={catalog.datasets.map((d) => [
              d.id,
              d.name + (taskReason[d.id] ? ' · ' + taskName(d.task) : ''),
            ])}
            value={cfg.dataset}
            onChange={changeDataset}
          >
            <IconButton title="Importer un CSV" className="outlined" onClick={openUpload}>
              <Upload />
            </IconButton>
          </Select>
          {!builtIn && (
            <Select
              label="Colonne cible"
              items={dataset.columns.map((c) => [c, c])}
              value={cfg.target}
              onChange={(target) =>
                patch({ target, ...(target === dataset.target ? task(dataset.task) : {}) })
              }
            />
          )}
          <div className="task">
            {['classification', 'regression'].map((v, i) => (
              <button
                key={v}
                type="button"
                aria-pressed={v === cfg.task}
                onClick={() => {
                  if (cfg.task !== v) patch(task(v))
                }}
              >
                {i ? 'Régression' : 'Classification'}
              </button>
            ))}
          </div>
          {recommended && cfg.task !== recommended && (
            <div className="taskWarning" role="status">
              {taskReason[dataset.id] || 'Vérifiez la nature de la cible du CSV.'}
              <button type="button" onClick={() => patch(task(recommended))}>
                Utiliser {taskName(recommended)}
              </button>
            </div>
          )}
          <Select
            label="Modèle"
            icon={Boxes}
            value={cfg.model}
            items={catalog.models.map((m) => [m.id, m.name])}
            onChange={(id) =>
              patch({ model: id, ranges: defaultRanges(lookup(catalog.models, id)) })
            }
          />
          <Select
            label="Métrique"
            icon={Crosshair}
            value={cfg.metric}
            items={catalog.metrics[cfg.task].map((m) => [m, metrics[m]])}
            onChange={(metric) => patch({ metric })}
          />
        </div>
        <div className="group ranges">
          <div className="rangeHead">
            <h3>Hyperparamètres</h3>
            <span>Min</span>
            <span>Max</span>
          </div>
          {Object.entries(model.params).map(([k, p]) => (
            <div className="range" key={k}>
              <label title={k}>{k}</label>
              {['min', 'max'].map((part) => (
                <NumberInput
                  key={part}
                  label={k + ' ' + part}
                  value={cfg.ranges[k][part]}
                  min={part === 'max' ? cfg.ranges[k].min : p.low}
                  max={p.high}
                  step={p.integer ? 1 : 'any'}
                  update={(n) => updateRange(k, part, n)}
                />
              ))}
            </div>
          ))}
        </div>
        <div className="group budget">
          <div className="between">
            <label>Budget d’essais</label>
            <NumberInput
              label="Budget d’essais"
              value={cfg.budget}
              min={1}
              max={200}
              update={(budget) => patch({ budget })}
            />
          </div>
          <input
            aria-label="Nombre d’essais"
            type="range"
            min="1"
            max="200"
            value={cfg.budget || 1}
            style={{ '--pc': ((cfg.budget - 1) * 100) / 199 + '%' }}
            onChange={(e) => patch({ budget: +e.target.value })}
          />
          <div className="between limits">
            <span>1</span>
            <span>200</span>
          </div>
        </div>
        <button type="button" className="advanced" onClick={() => setAdvanced(true)}>
          <Settings2 size={15} />
          Paramètres avancés
          <ChevronRight size={15} />
        </button>
      </div>
      <footer>
        <button
          type="submit"
          className="btn primary launch"
          disabled={busy}
          aria-busy={busy}
          aria-label={busy ? 'Recherche en cours' : 'Lancer la recherche'}
        >
          <span className="launch-idle" aria-hidden={busy}>
            <Play fill="currentColor" size={14} />
            Lancer la recherche
          </span>
          <span className="launch-state" aria-hidden={!busy}>
            <LoaderCircle size={16} className={busy ? 'spin' : ''} />
            Recherche en cours
          </span>
        </button>
      </footer>
      {advanced && (
        <Modal close={() => setAdvanced(false)} icon={Settings2} title="Paramètres avancés">
          <div className="stack">
            <label>
              Nom de l’expérience
              <input
                value={cfg.name || ''}
                maxLength={120}
                placeholder={model.name + ' · ' + dataset.name}
                onChange={(e) => patch({ name: e.target.value })}
              />
            </label>
            <Select
              label="Méthode"
              value={cfg.methods.length > 1 ? 'all' : cfg.methods[0]}
              onChange={(v) => patch({ methods: v === 'all' ? ['tabu', 'random', 'grid'] : [v] })}
              items={[...Object.entries(methods), ['all', 'Comparer les trois méthodes']]}
            />
            <div className="pair">
              {numField('repeats', 'Répétitions', 1, 5)}
              {numField('seed', 'Graine aléatoire', 0, 2147483647)}
            </div>
            {cfg.methods.includes('tabu') && (
              <div className="pair">
                {numField('tenure', 'Durée taboue (étapes)', 1, 30)}
                {numField('neighbors', 'Voisins par étape', 1, 30)}
              </div>
            )}
            <h3>Pas de variation</h3>
            <div className="pair">
              {Object.entries(model.params).map(([k, p]) => (
                <div key={k} className="field">
                  <label>{k}</label>
                  <NumberInput
                    label={k + ' pas'}
                    value={cfg.ranges[k].step}
                    min={p.integer ? 1 : 0.000001}
                    step={p.integer ? 1 : 'any'}
                    max={p.high}
                    update={(n) => updateRange(k, 'step', n)}
                  />
                </div>
              ))}
            </div>
            <p>
              Une valeur identique pour le minimum et le maximum fixe le paramètre. Chaque méthode
              dispose du même budget par répétition.
            </p>
            <button
              type="button"
              className="btn primary"
              onClick={(e) => {
                if (
                  [...e.target.closest('dialog').querySelectorAll('input')].every((i) =>
                    i.reportValidity(),
                  )
                )
                  setAdvanced(false)
              }}
            >
              Terminé
            </button>
          </div>
        </Modal>
      )}
    </form>
  )
}
