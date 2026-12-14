import React, { useState, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { Welcome } from './Welcome'
import '@fontsource-variable/inter'
import '@fontsource-variable/jetbrains-mono'
import {
  FlaskConical,
  ChevronDown,
  ChevronRight,
  Plus,
  History,
  Database,
  CircleHelp,
  LayoutDashboard,
  GitCompareArrows,
  Download,
  Clock3,
  Box,
  SlidersHorizontal,
  LoaderCircle,
  X,
  Activity,
} from 'lucide-react'
import {
  api,
  lookup,
  IconButton,
  Badge,
  pending,
  methods,
  time,
  defaultRanges,
  taskName,
  taskReason,
  Modal,
} from './common'
import { Config } from './Config'
import { newRecord } from './records'
import { Surface, Summary, TrialList } from './Results'
import { CompareDialog, Comparison, DataDialog, ExportDialog, Help, HistoryDialog } from './Dialogs'
import './style.css'
import './layout.css'

function defaults(c) {
  const m = lookup(c.models, 'forest')
  return {
    dataset: 'digits',
    task: 'classification',
    target: 'target',
    metric: 'accuracy',
    model: m.id,
    ranges: defaultRanges(m),
    budget: 36,
    neighbors: 4,
    tenure: 3,
    repeats: 1,
    methods: ['tabu'],
    seed: 849,
  }
}
function liveData(run) {
  const last = run.live?.at(-1)
  if (!last) return null
  const { method, repeat } = last
  const trials = run.live
    .filter((v) => v.method === method && v.repeat === repeat)
    .map((v) => v.trial)
  return { method, repeat, trials, best: trials.find((t) => t.score === last.trial.bestScore) }
}

// Only polling a live search produces motion. Opening saved results, changing
// the selected method or scrubbing the replay never goes through this path.
function advance(previous, run) {
  if (previous.run?.id !== run.id || !pending(previous.run)) return previous
  const data = run.result?.runs[0] || liveData(run)
  if (!data) return { run }
  const earlier = (previous.run.live || [])
    .filter((v) => v.method === data.method && v.repeat === data.repeat)
    .map((v) => v.trial)
  const record = newRecord(earlier, data.trials, run.config.metric)
  const sameSeries =
    previous.record?.method === data.method && previous.record?.repeat === data.repeat
  return {
    run,
    record: record
      ? {
          method: data.method,
          repeat: data.repeat,
          index: record.index,
          from: earlier.at(-1)?.bestScore ?? data.trials[0].score,
        }
      : sameSeries
        ? previous.record
        : null,
    revealWinner: run.status === 'completed',
  }
}

function App() {
  const [welcome, setWelcome] = useState(() => location.hash !== '#experience')
  useEffect(() => {
    function navigate() {
      const home = location.hash !== '#experience'
      const switchPage = () => {
        flushSync(() => setWelcome(home))
        window.scrollTo(0, 0)
        document.querySelector(home ? '.introLink' : '.top .brand')?.focus({ preventScroll: true })
      }
      if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches)
        document.startViewTransition(switchPage)
      else switchPage()
    }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])
  const [catalog, setCatalog] = useState(null),
    [cfg, setCfg] = useState(null)
  const [{ run, record, revealWinner }, setSnapshot] = useState({ run: null }),
    [runs, setRuns] = useState([])
  const [modal, dialog] = useState(''),
    [guide, setGuide] = useState(false)
  const [index, changeIndex] = useState(0),
    [active, setActive] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(''),
    [message, setMessage] = useState('')
  const [panel, setPanel] = useState(() => window.innerWidth >= 1060)
  const [draft, setDraft] = useState('')
  const [loading, loadingState] = useState(true)
  const timer = useRef()
  function notify(text) {
    close()
    setMessage(text)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setMessage(''), 4800)
  }
  function close() {
    dialog('')
  }
  function select(i) {
    changeIndex(i)
    setSnapshot(({ run }) => ({ run }))
    setActive(null)
    setGuide(false)
  }
  function show(r) {
    setSnapshot({ run: r })
    setCfg({ ...r.config, name: r.name })
    select(0)
    close()
    if (innerWidth < 1060) setPanel(false)
    window.scrollTo(0, 0)
  }
  async function init() {
    try {
      const c = await api('bootstrap')
      const r = c.runs.length ? await api('runs/' + c.runs[0].id) : null
      setCatalog(c)
      setRuns(c.runs)
      if (r) show(r)
      else setCfg(defaults(c))
    } catch (e) {
      setError('Le serveur local est indisponible. Vérifiez que Tabu AI est lancé.')
    } finally {
      loadingState(false)
    }
  }
  useEffect(() => {
    init()
    const mq = matchMedia('(min-width:1060px)')
    const resize = () => setPanel(mq.matches)
    mq.addEventListener('change', resize)
    return () => mq.removeEventListener('change', resize)
  }, [])
  useEffect(() => {
    if (!pending(run)) return
    let disposed = false,
      timeout
    const poll = async () => {
      try {
        const r = await api('runs/' + run.id)
        if (disposed) return
        setSnapshot((prev) => advance(prev, r))
        if (r.status === 'completed') setActive(null)
        if (!pending(r)) {
          setRuns(await api('runs'))
          return
        }
      } catch {
        if (!disposed) notify('Reconnexion au serveur…')
      }
      if (!disposed) timeout = setTimeout(poll, 240)
    }
    timeout = setTimeout(poll, 160)
    return () => {
      disposed = true
      clearTimeout(timeout)
    }
  }, [run?.id, run?.status])
  useEffect(() => {
    if (!revealWinner) return
    const id = setTimeout(() => setSnapshot((prev) => ({ ...prev, revealWinner: false })), 1000)
    return () => clearTimeout(id)
  }, [revealWinner])
  useEffect(() => {
    function esc(e) {
      if (e.key === 'Escape' && !modal && innerWidth < 1060) setPanel(false)
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [modal])
  if (welcome) return <Welcome />
  if (loading || error)
    return (
      <div className="startup">
        <img src="/mark.svg" alt="" />
        {error || 'Chargement de Tabu AI…'}
        {error && (
          <button className="btn" onClick={() => location.reload()}>
            Réessayer
          </button>
        )}
      </div>
    )
  async function launch(override = {}) {
    if (submitting || pending(run)) return
    setSubmitting(true)
    try {
      let config = { ...cfg, ...override }
      if (
        run &&
        config.name === run.name &&
        (cfg.dataset !== run.config.dataset || cfg.model !== run.config.model)
      )
        config.name = ''
      const r = await api('runs', config)
      show(r)
      setRuns((old) => [r, ...old])
      if (r.config.budget < config.budget)
        notify('Budget ajusté à ' + r.config.budget + ' combinaisons distinctes.')
    } catch (e) {
      notify(e.message)
    } finally {
      setSubmitting(false)
    }
  }
  async function load(id) {
    try {
      show(await api('runs/' + id))
    } catch (e) {
      notify(e.message)
    }
  }
  async function history() {
    try {
      setRuns(await api('runs'))
      dialog('history')
    } catch (e) {
      notify(e.message)
    }
  }
  async function remove(id) {
    try {
      await api('runs/' + id, undefined, 'DELETE')
      const next = await api('runs')
      setRuns(next)
      if (run?.id === id) {
        if (next.length) await load(next[0].id)
        else {
          setSnapshot({ run: null })
          setCfg(defaults(catalog))
          close()
          setPanel(true)
        }
      } else close()
    } catch (e) {
      notify(e.message)
    }
  }
  async function cancel() {
    try {
      const r = await api('runs/' + run.id + '/cancel', {})
      if (!pending(r)) setSnapshot((prev) => advance(prev, r))
      notify('Arrêt demandé.')
    } catch (e) {
      notify(e.message)
    }
  }
  function choose(d) {
    setCfg({
      ...cfg,
      dataset: d.id,
      target: d.target,
      task: d.task,
      metric: d.task === 'classification' ? 'accuracy' : 'rmse',
    })
    close()
    setPanel(true)
  }
  async function upload(file) {
    const body = new FormData()
    body.append('file', file)
    const d = await api('datasets', body)
    setCatalog({ ...catalog, datasets: [...catalog.datasets, d] })
    choose(d)
  }
  const result = run?.result?.runs
  const data = result?.[index] || (run ? liveData(run) : null)
  const config = run?.config || cfg
  const source = lookup(catalog.datasets, config.dataset)
  const compare = () => dialog('compare')
  const how = () => {
    close()
    setActive(1)
    setGuide(true)
    if (innerWidth < 1060) setPanel(false)
  }
  const inspect = (i) => {
    setActive(i)
    setGuide(true)
  }
  const newRun = () => {
    setDraft('')
    dialog('new')
  }
  const startNew = () => {
    setSnapshot({ run: null })
    select(0)
    setCfg({ ...defaults(catalog), name: draft.trim() })
    close()
    setPanel(true)
    window.scrollTo(0, 0)
  }
  return (
    <>
      <div className="top">
        <a className="brand" href="#" aria-label="Retour à l’accueil">
          <img src="/mark.svg" alt="" />
          Tabu <em>AI</em>
        </a>
        <div className="crumb">
          <button onClick={history}>
            <FlaskConical size={15} />
            Expériences
          </button>
          <ChevronRight size={13} />
        </div>
        <button className="current" onClick={history}>
          <span>{run?.name || cfg.name || 'Nouvelle expérience'}</span>
          <ChevronDown size={14} />
        </button>
        <button className="btn new" onClick={newRun} title="Nouvelle expérience">
          <Plus size={16} />
          <span>Nouvelle expérience</span>
        </button>
      </div>
      <div className={'shell ' + (panel ? 'open' : '')}>
        <nav>
          <IconButton
            className="home"
            title="Afficher ou masquer la configuration"
            onClick={() => {
              window.scrollTo(0, 0)
              setPanel(!panel)
            }}
          >
            <LayoutDashboard />
          </IconButton>
          <IconButton title="Historique" onClick={history}>
            <History />
          </IconButton>
          <IconButton title="Jeux de données" onClick={() => dialog('data')}>
            <Database />
          </IconButton>
          <IconButton title="Comparaison" disabled={submitting || pending(run)} onClick={compare}>
            <GitCompareArrows />
          </IconButton>
          <div className="spacer" />
          <IconButton title="Guide" onClick={() => dialog('help')}>
            <CircleHelp />
          </IconButton>
          <div className="server" title="Serveur local connecté">
            <Activity size={16} />
          </div>
        </nav>
        {panel && (
          <>
            <button
              className="scrim"
              aria-label="Fermer la configuration"
              onClick={() => setPanel(false)}
            />
            <Config
              {...{ catalog, cfg, setCfg, run, submitting }}
              launch={() => launch()}
              openUpload={() => dialog('data')}
              close={() => setPanel(false)}
              reset={() => setCfg(run ? { ...run.config, name: run.name } : defaults(catalog))}
            />
          </>
        )}
        <main>
          <div className="toolbar">
            {!panel && (
              <IconButton title="Configuration" className="outlined" onClick={() => setPanel(true)}>
                <SlidersHorizontal />
              </IconButton>
            )}
            <div className="heading">
              <h1>{methods[data?.method || config.methods[0]]}</h1>
              {run && <Badge value={run.status} />}
            </div>
            <div className="actions">
              <button
                className="btn"
                onClick={compare}
                disabled={submitting || pending(run)}
                title="Comparer"
              >
                <GitCompareArrows size={15} />
                <span>Comparer</span>
              </button>
              <button
                className="btn"
                onClick={() => dialog('export')}
                disabled={!result}
                title="Exporter"
              >
                <Download size={15} />
                <span>Exporter</span>
              </button>
            </div>
          </div>
          {run && taskReason[source.id] && config.task !== source.task && (
            <div className="taskWarning" role="status">
              <b>
                {source.name} · {taskName(config.task)} — {taskName(source.task).toLowerCase()}{' '}
                recommandée.{' '}
              </b>
              {taskReason[source.id]} Pour obtenir des scores adaptés, lancez une recherche avec la
              tâche recommandée.
            </div>
          )}
          {pending(run) && (
            <div className="progress">
              <div style={{ width: run.progress * 100 + '%' }} />
              <span>
                {!panel && 'Recherche en cours · '}
                {run.completedTrials} / {config.budget * config.methods.length * config.repeats}{' '}
                essais
              </span>
              <button onClick={cancel}>Arrêter</button>
            </div>
          )}
          {result?.length > 1 && (
            <>
              <Comparison run={run} index={index} setIndex={select} />
              <div className="chooseRun">
                <label>Détail du parcours</label>
                <select
                  aria-label="Parcours"
                  value={index}
                  onChange={(e) => select(+e.target.value)}
                >
                  {result.map((r, i) => (
                    <option key={i} value={i}>
                      {methods[r.method]} · Répétition {r.repeat}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}
          {data ? (
            <React.Fragment key={run.id + data.method + data.repeat}>
              <div className="work">
                <Surface
                  {...{ data, active, setActive, guide, setGuide, revealWinner }}
                  cfg={config}
                />
                <Summary
                  {...{ data, active, setActive, notify, inspect, record }}
                  metric={config.metric}
                />
              </div>
              <div className="trialSection">
                <TrialList data={data} metric={config.metric} active={active} select={inspect} />
                <div className="cost" title="Durée du parcours">
                  <Clock3 size={13} />
                  {time(data.elapsed ?? run.elapsed)}
                </div>
              </div>
            </React.Fragment>
          ) : (
            <div className="panel emptyState">
              {pending(run) ? <LoaderCircle className="spin" size={32} /> : <Box size={32} />}
              <h2>
                {pending(run)
                  ? 'Préparation des essais…'
                  : run?.status === 'failed'
                    ? 'Échec du calcul'
                    : run?.status === 'cancelled'
                      ? 'Expérience annulée'
                      : 'Configurez votre expérience'}
              </h2>
              <p>
                {run?.error ||
                  (!pending(run) &&
                    'Choisissez vos données, ajustez les plages et lancez la recherche.')}
              </p>
              {!pending(run) && (
                <button className="btn" onClick={() => setPanel(true)}>
                  <SlidersHorizontal size={15} />
                  Configuration
                </button>
              )}
            </div>
          )}
          {data && (
            <div className="footnote">
              <span>
                {lookup(catalog.models, config.model).name} ·{' '}
                {lookup(catalog.datasets, config.dataset).name} · Graine {data.seed ?? config.seed}
              </span>
              <span>
                Entraînement {time(data.fitTime)} · Total {time(run.elapsed)}
              </span>
            </div>
          )}
        </main>
      </div>
      {modal === 'history' && <HistoryDialog {...{ runs, load, remove, close }} />}
      {modal === 'data' && <DataDialog {...{ catalog, upload, choose, close }} />}
      {modal === 'compare' && <CompareDialog {...{ catalog, cfg, launch, close, submitting }} />}
      {modal === 'export' && <ExportDialog {...{ run, data, close }} />}
      {modal === 'help' && <Help close={close} guide={data ? how : null} />}
      {modal === 'new' && (
        <Modal title="Nouvelle expérience" icon={FlaskConical} close={close}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              startNew()
            }}
          >
            <label>
              Nom de l’expérience
              <input
                placeholder="Ex. Classification de vins"
                autoFocus
                maxLength={120}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
            </label>
            <p>
              Sans nom, l’expérience prendra le nom du modèle et du jeu de données. Elle sera
              enregistrée dès le lancement.
            </p>
            <button className="btn primary">
              Configurer l’expérience
              <ChevronRight size={15} />
            </button>
          </form>
        </Modal>
      )}
      {message && (
        <div role="alert" className="toast">
          {message}
          <IconButton title="Fermer le message" onClick={() => setMessage('')}>
            <X />
          </IconButton>
        </div>
      )}
    </>
  )
}
createRoot(document.getElementById('root')).render(<App />)
