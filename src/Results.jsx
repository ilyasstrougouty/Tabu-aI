import React, { useState, useEffect } from 'react'
import {
  Box,
  Maximize,
  Minimize,
  Plus,
  Minus,
  RotateCcw,
  BookOpen,
  Play,
  Pause,
  ChevronDown,
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Copy,
  Check,
  Trophy,
  Table2,
  Filter,
  TrendingUp,
  TrendingDown,
  SlidersHorizontal,
  StepBack,
  StepForward,
} from 'lucide-react'
import Landscape from './Landscape'
import { num, time, metrics, score, downward, percent, IconButton } from './common'

function explanation(t, trials, method, cfg) {
  const start = t.index === 1
  const ref = trials
    .slice(0, t.index - 1)
    .reverse()
    .find((v) => v.selected && v.step < t.step)
  const changes = ref
    ? Object.keys(t.params)
        .filter((k) => t.params[k] !== ref.params[k])
        .map((k) => k + ' passe de ' + num(ref.params[k], 6) + ' à ' + num(t.params[k], 6))
        .join(', ')
    : ''
  if (method !== 'tabu')
    return [
      method === 'grid' ? 'Grille de recherche' : 'Tirage aléatoire',
      method === 'grid'
        ? 'La grille énumère les combinaisons. Si le budget est limité, on échantillonne des indices régulièrement espacés dans cette grille.'
        : 'Chaque essai tire une combinaison distincte au hasard, sans utiliser les scores des essais précédents.',
    ]
  if (start)
    return [
      'Initialisation',
      'Un tirage fixe le point de départ. Son score sur les données de validation devient le premier record.',
    ]
  if (t.aspiration)
    return [
      'Aspiration',
      'Ce retour interdit améliore le record. La règle d’aspiration autorise donc ce voisin.',
    ]
  if (t.released)
    return [
      'Mémoire assouplie',
      'Tous les voisins étaient interdits. La recherche a levé les restrictions les plus anciennes pour pouvoir continuer.',
    ]
  if (t.tabu)
    return [
      'Mouvement tabou',
      'Revenir à une valeur récente est interdit pendant ' +
        cfg.tenure +
        ' étapes, sauf si le score bat le record.',
    ]
  if (t.selected)
    return [
      'Déplacement retenu',
      'Le meilleur voisin autorisé devient le nouveau point de départ, même si la performance diminue. Le retour est bloqué pour ' +
        cfg.tenure +
        ' étapes.',
    ]
  return [
    'Évaluation du voisin',
    'On évalue une configuration proche' +
      (changes ? ' où ' + changes : '') +
      '. Le meilleur voisin autorisé du groupe détermine le prochain déplacement.',
  ]
}

export function Surface({ data, cfg, active, setActive, guide, setGuide, revealWinner }) {
  const { trials, method } = data
  const [expanded, setExpanded] = useState(false)
  const [measured, setMeasured] = useState(false)
  const [playing, play] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [zoom, setZoom] = useState(1)
  const [reset, recenter] = useState(0)
  const n = trials.length
  const current = Math.min(active ?? n, n)
  const finalResult = data.testScore != null && current === n
  const t = trials[current - 1]
  const select = (i) => {
    play(false)
    setActive(Math.min(n, Math.max(1, i)))
  }
  const large = expanded || guide
  const close = () => {
    setExpanded(false)
    setGuide(false)
    play(false)
  }
  useEffect(() => {
    if (!large) return
    const key = (e) => {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [large])
  useEffect(() => {
    if (!playing) return
    if (current >= n) {
      play(false)
      return
    }
    const id = setTimeout(() => setActive(current + 1), (guide ? 3100 : 680) / speed)
    return () => clearTimeout(id)
  }, [current, playing, speed, guide, n])
  const [title, body] = explanation(t, trials, method, cfg)
  return (
    <div className={'surface panel' + (large ? ' enlarged' : '')}>
      <header>
        <Box size={17} />
        <h2>Espace de recherche</h2>
        <button
          className={'learn' + (guide ? ' selected' : '')}
          onClick={() => {
            select(guide ? n : 1)
            setGuide(!guide)
          }}
        >
          <BookOpen size={14} />
          {guide ? 'Quitter le guide' : 'Comprendre la 3D'}
        </button>
        <IconButton
          title={large ? 'Réduire' : 'Plein écran'}
          onClick={() => (large ? close() : setExpanded(true))}
        >
          {large ? <Minimize /> : <Maximize />}
        </IconButton>
      </header>
      <div className="stage">
        <div className="scene">
          <Landscape
            finalResult={finalResult}
            revealWinner={revealWinner && active === null}
            measured={measured}
            trials={trials}
            metric={cfg.metric}
            resetKey={reset}
            zoom={zoom}
            activeIndex={active}
            onSelect={select}
          />
          <div className="mapTools">
            <IconButton title="Zoom avant" onClick={() => setZoom((v) => Math.min(2.2, v * 1.15))}>
              <Plus />
            </IconButton>
            <IconButton
              title="Zoom arrière"
              onClick={() => setZoom((v) => Math.max(0.55, v / 1.15))}
            >
              <Minus />
            </IconButton>
            <IconButton
              title="Recentrer"
              onClick={() => {
                setZoom(1)
                recenter((v) => v + 1)
              }}
            >
              <RotateCcw />
            </IconButton>
          </div>
          <div className="legend">
            <span>
              <i className="pathKey" />
              Trajectoire
            </span>
            {method === 'tabu' && (
              <span>
                <i className="dotKey" />
                Voisins
              </span>
            )}
            <span>
              <i
                className="haloKey"
                style={{ background: finalResult ? 'var(--mint)' : 'var(--indigo)' }}
              />
              {finalResult ? 'Meilleur essai' : 'En tête'}
            </span>
          </div>
          <div className="mode" role="group" aria-label="Représentation 3D">
            <button
              aria-pressed={!measured}
              onClick={() => setMeasured(false)}
              title="Relief illustratif du parcours"
            >
              Schéma
            </button>
            <button
              aria-pressed={measured}
              onClick={() => setMeasured(true)}
              title="Coordonnées et scores réellement mesurés"
            >
              Mesures
            </button>
          </div>
        </div>
        {guide && (
          <aside className="guide">
            <h3>{method === 'tabu' ? 'Tabu Search' : 'Recherche'} pas à pas</h3>
            <p>
              {measured
                ? 'Les deux premiers paramètres fixent la position. La hauteur représente le score de validation. Plusieurs essais peuvent se superposer. ' +
                  (downward(cfg.metric)
                    ? 'Le score le plus bas gagne.'
                    : 'Le score le plus élevé gagne.')
                : 'Le relief et les positions sont schématiques. Chaque point représente un essai réel. La ligne relie les choix successifs. Passez à « Mesures » pour voir les coordonnées réelles.'}
            </p>
            <small>
              ESSAI {current} / {n}
            </small>
            <h2>{title}</h2>
            <p>{body}</p>
            <div className="between">
              <span>Validation</span>
              <b>{score(t.score, cfg.metric)}</b>
            </div>
            <div className="between">
              <span>Record à cet instant</span>
              <b className="mint">{score(t.bestScore, cfg.metric)}</b>
            </div>
            <Params params={t.params} />
            {current === n && (
              <p>
                Budget atteint. Le meilleur réglage est réentraîné sur les données d’apprentissage
                et de validation, puis évalué sur le test réservé. L’optimum global reste inconnu.
              </p>
            )}
            <button className="btn primary" onClick={() => select(current === n ? 1 : current + 1)}>
              {current === n ? 'Recommencer' : 'Continuer'}
              <StepForward size={14} />
            </button>
          </aside>
        )}
      </div>
      <div className="playbar">
        <IconButton
          title={playing ? 'Pause' : 'Lire le parcours'}
          className="play"
          onClick={() => {
            if (!playing && current === n) setActive(1)
            play(!playing)
          }}
        >
          {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
        </IconButton>
        <IconButton
          title="Essai précédent"
          disabled={current <= 1}
          onClick={() => select(current - 1)}
        >
          <StepBack fill="currentColor" />
        </IconButton>
        <IconButton
          title="Essai suivant"
          disabled={current >= n}
          onClick={() => select(current + 1)}
        >
          <StepForward fill="currentColor" />
        </IconButton>
        <span>
          Essai <b>{current}</b> / {n}
        </span>
        <input
          type="range"
          aria-label="Parcours des essais"
          min={1}
          max={n}
          value={current}
          onChange={(e) => select(+e.target.value)}
          style={{ '--pc': 100 * (n === 1 ? 1 : (current - 1) / (n - 1)) + '%' }}
        />
        <button
          className="speed"
          title="Vitesse de lecture"
          onClick={() => setSpeed(speed === 2 ? 0.5 : speed * 2)}
        >
          {num(speed)}×
        </button>
      </div>
    </div>
  )
}

function Curve({ trials, metric, select, active }) {
  const [hover, setHover] = useState(null)
  const n = trials.length
  const vals = trials.map((t) => t.score)
  const percentage = percent(metric)
  const hi = percentage
    ? Math.min(1, Math.max(0.1, Math.ceil(Math.max(...vals) * 10) / 10))
    : Math.max(...vals)
  const lo = percentage
    ? Math.min(Math.floor(Math.min(...vals) * 10) / 10, hi - 0.1)
    : Math.min(...vals)
  const x = (i) => (n === 1 ? 126 : 2 + (248 * i) / (n - 1)),
    y = (v) => (hi === lo ? 39 : 8 + (62 * (hi - v)) / (hi - lo))
  const line = trials.map((t, i) => [x(i), y(t.bestScore)])
  const raw = vals.map((v, i) => [x(i), y(v)])
  const p = hover ?? (active ? Math.min(active, n) - 1 : n - 1)
  const pointer = (e) => {
    const rect = e.currentTarget.getBoundingClientRect()
    return Math.max(
      0,
      Math.min(n - 1, Math.round(((e.clientX - rect.left) / rect.width) * (n - 1))),
    )
  }
  return (
    <div
      className="curve scaled"
      onPointerMove={(e) => setHover(pointer(e))}
      onPointerLeave={() => setHover(null)}
      onClick={(e) => select(pointer(e) + 1)}
    >
      {
        <div className="scoreScale">
          {[hi, (hi + lo) / 2, lo].map((v, i) => (
            <span key={i}>
              {hi === lo && i !== 1
                ? ''
                : percentage
                  ? num(100 * v, 0) + ' %'
                  : v.toLocaleString('fr-FR', {
                      maximumSignificantDigits: 4,
                      notation: Math.abs(v) >= 10000 ? 'scientific' : 'standard',
                    })}
            </span>
          ))}
        </div>
      }
      <svg viewBox="0 0 252 82" preserveAspectRatio="none">
        <defs>
          <linearGradient id="fill" x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="var(--accent)" stopOpacity=".24" />
            <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[8, 39, 70].map((v) => (
          <path key={v} d={'M0 ' + v + 'h252'} stroke="var(--line)" strokeDasharray="3 4" />
        ))}
        <path d={'M' + line.join(' L') + ' V82 H2 Z'} fill="url(#fill)" />
        <polyline
          points={raw.join(' ')}
          stroke="var(--sky)"
          strokeOpacity=".82"
          strokeWidth="1.25"
          fill="none"
          vectorEffect="non-scaling-stroke"
        />
        <polyline
          points={line.join(' ')}
          stroke="var(--accent)"
          strokeLinejoin="round"
          strokeWidth="2"
          fill="none"
          vectorEffect="non-scaling-stroke"
        />
        {line[p] && <circle cx={line[p][0]} cy={line[p][1]} r={3} fill="var(--accent)" />}
      </svg>
      {hover != null && trials[p] && (
        <div className="hoverLabel">
          #{p + 1} · {score(trials[p].score, metric)}
          <br />
          Record {score(trials[p].bestScore, metric)}
        </div>
      )}
      <div className="between ticks">
        {[...new Set([1, Math.ceil(n / 3), Math.ceil((2 * n) / 3), n])].map((i) => (
          <span key={i}>{i}</span>
        ))}
      </div>
    </div>
  )
}
function Params({ params }) {
  return (
    <div className="params">
      {Object.entries(params).map(([key, v]) => (
        <div key={key} className="between">
          <code>{key}</code>
          <code>{num(v, 8)}</code>
        </div>
      ))}
    </div>
  )
}
function ScoreDigits({ best, metric, record }) {
  const display = score(best.score, metric)
  const old = record?.index === best.index ? score(record.from, metric) : display
  // Align places even when a record crosses 100% or changes decimal precision.
  const decimal = (v) => v.split(',')[0].replace(' %', '').length
  const offset = decimal(old) - decimal(display)
  return (
    <strong
      title="Score de validation"
      aria-live="polite"
      aria-atomic="true"
      className={downward(metric) ? 'lower-better' : ''}
    >
      {Array.from(display, (char, i) => {
        if (!/\d/.test(char)) return char
        const changed = char !== old[i + offset]
        return (
          <i
            key={changed ? i + '-' + record.index : i}
            className={changed ? 'record-change' : undefined}
          >
            {char}
          </i>
        )
      })}
    </strong>
  )
}
export function Summary({ data, metric, active, setActive, notify, inspect, record }) {
  const { best, trials, testScore } = data
  const [copied, setCopied] = useState(false)
  const improvement = best.score - trials[0].score
  async function copy() {
    try {
      await navigator.clipboard.writeText(JSON.stringify(best.params, null, 2))
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch {
      notify('Copie indisponible. Exportez les paramètres en JSON.')
    }
  }
  return (
    <div className="summary">
      <div className="panel best">
        <header>
          <Trophy size={16} className="gold" />
          <h2>Meilleure validation</h2>
          <span
            className="metric"
            title={downward(metric) ? 'Plus bas = meilleur' : 'Plus haut = meilleur'}
          >
            {metrics[metric]} {downward(metric) ? '↓' : '↑'}
          </span>
        </header>
        <div className="valueRow">
          <ScoreDigits best={best} metric={metric} record={record} />
          <div className="scoreChange">
            <small>Essai 1 · {score(trials[0].score, metric)}</small>
            {Math.abs(improvement) > 1e-8 && (
              <span title="Évolution depuis le premier essai">
                {downward(metric) ? <TrendingDown size={15} /> : <TrendingUp size={15} />}
                {improvement > 0 ? '+' : ''}
                {num(improvement * (percent(metric) ? 100 : 1), percent(metric) ? 2 : 4)}
                {percent(metric) ? ' pts' : ''}
              </span>
            )}
          </div>
        </div>
        <Curve trials={trials} metric={metric} active={active} select={setActive} />
        <div className="testScore between">
          <span title="Évaluation après réentraînement sur les données d’apprentissage et de validation">
            Test final
          </span>
          <b>{score(testScore, metric)}</b>
        </div>
      </div>
      <div className="panel winner">
        <header>
          <SlidersHorizontal size={15} />
          <h2>Meilleurs paramètres</h2>
          <IconButton title="Copier les paramètres" onClick={copy}>
            {copied ? <Check className="mint" /> : <Copy />}
          </IconButton>
        </header>
        <Params params={best.params} />
        <button className="winnerLink" onClick={() => inspect(best.index)}>
          Voir l’essai #{best.index}
          <ArrowUpRight size={14} />
        </button>
      </div>
    </div>
  )
}

export function TrialList({ data, metric, active, select }) {
  const [sort, setSort] = useState('index'),
    [desc, setDesc] = useState(false),
    [filter, setFilter] = useState('all')
  const [page, setPage] = useState(0)
  const keys = Object.keys(data.trials[0].params)
  const rows = data.trials
    .filter((t) => filter === 'all' || t[filter])
    .sort((a, b) => ((a[sort] ?? a.params[sort]) - (b[sort] ?? b.params[sort])) * (desc ? -1 : 1))
  const cols = [
    ['index', 'Essai'],
    ...keys.map((k) => [k, k]),
    ['score', metrics[metric]],
    ['fitTime', 'Durée'],
  ]
  const pages = Math.max(1, Math.ceil(rows.length / 10)),
    cur = Math.min(page, pages - 1)
  return (
    <section className="panel list">
      <header>
        <Table2 size={16} />
        <h2>Historique des essais</h2>
        <span className="count">{data.trials.length}</span>
        {data.method === 'tabu' && (
          <div className="filter">
            <Filter size={13} />
            <select
              aria-label="Filtrer les essais"
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value)
                setPage(0)
              }}
            >
              <option value="all">Tous les essais</option>
              <option value="selected">Retenus</option>
              <option value="tabu">Tabous</option>
            </select>
            <ChevronDown size={12} />
          </div>
        )}
      </header>
      <div className="tableWrap">
        <table>
          <thead>
            <tr>
              {cols.map(([key, name]) => (
                <th key={key}>
                  <button
                    onClick={() => {
                      setPage(0)
                      setDesc(sort === key ? !desc : key === 'score' && !downward(metric))
                      setSort(key)
                    }}
                  >
                    {name}
                    {sort === key && (desc ? <ArrowDown size={12} /> : <ArrowUp size={12} />)}
                  </button>
                </th>
              ))}
              <th>Décision</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(cur * 10, cur * 10 + 10).map((t) => (
              <tr
                key={t.index}
                onClick={() => select(t.index)}
                className={active === t.index ? 'activeRow' : ''}
              >
                <td>
                  <button className="index">
                    #{String(t.index).padStart(2, '0')}
                    {t.index === data.best.index && <Trophy size={12} className="gold" />}
                  </button>
                </td>
                {keys.map((k) => (
                  <td key={k}>{num(t.params[k], 8)}</td>
                ))}
                <td className={t.index === data.best.index ? 'mint' : ''}>
                  {score(t.score, metric)}
                </td>
                <td>{time(t.fitTime)}</td>
                <td>
                  <span className={'decision ' + (t.selected ? 'chosen' : t.tabu ? 'blocked' : '')}>
                    {data.method !== 'tabu'
                      ? 'Évalué'
                      : t.aspiration
                        ? 'Aspiration'
                        : t.released && t.selected
                          ? 'Libéré'
                          : t.selected
                            ? 'Retenu'
                            : t.tabu
                              ? 'Tabou'
                              : 'Voisin'}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p className="empty">Aucun essai pour ce filtre.</p>}
      </div>
      <footer>
        <span>{rows.length} essais</span>
        <button disabled={cur === 0} onClick={() => setPage(cur - 1)}>
          Précédent
        </button>
        {cur + 1} / {pages}
        <button disabled={cur + 1 >= pages} onClick={() => setPage(cur + 1)}>
          Suivant
        </button>
      </footer>
    </section>
  )
}
