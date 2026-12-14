import React, { useEffect, useRef } from 'react'
import { X, LoaderCircle } from 'lucide-react'

export const methods = { tabu: 'Tabu Search', grid: 'Grid Search', random: 'Random Search' }
export const metrics = {
  accuracy: 'Accuracy',
  recall: 'Recall',
  precision: 'Precision',
  f1: 'F1-score',
  r2: 'R²',
  mae: 'MAE',
  rmse: 'RMSE',
}
export const status = {
  completed: 'Terminée',
  running: 'En cours',
  queued: 'En attente',
  failed: 'Échec',
  cancelled: 'Annulée',
}
export const pending = (r) => ['queued', 'running'].includes(r?.status)
export const downward = (m) => ['mae', 'rmse'].includes(m)
export const taskName = (task) => (task === 'classification' ? 'Classification' : 'Régression')
export const taskHint = (d, target) => (target === d.target ? d.task : null)
export const taskReason = {
  digits: 'Les 1 797 images représentent des chiffres manuscrits. Chaque chiffre est une classe.',
  friedman:
    'Ces 1 000 observations synthétiques ont une cible continue qui dépend de cinq variables sur dix.',
  wine: 'Les codes 0, 1 et 2 désignent trois catégories de vin. Leur distance numérique n’a pas de sens.',
  iris: 'Les codes 0, 1 et 2 désignent trois espèces d’iris. Leur distance numérique n’a pas de sens.',
  diabetes: 'La cible est une mesure numérique continue.',
}
export const num = (n, d = 2, min = 0) =>
  n == null
    ? '—'
    : n.toLocaleString('fr-FR', { maximumFractionDigits: d, minimumFractionDigits: min })
export const percent = (m) => !['r2', 'mae', 'rmse'].includes(m)
export const score = (n, m, d = 2) =>
  n == null ? '—' : percent(m) ? num(n * 100, d, d) + ' %' : num(n, 4)
export const time = (s) => (s == null ? '—' : s < 1 ? num(s * 1000, 0) + ' ms' : num(s, 2) + ' s')
export const lookup = (list, id) => list?.find((item) => item.id === id)
export const defaultRanges = (model) =>
  Object.fromEntries(
    Object.entries(model.params).map(([k, { min, max, step }]) => [k, { min, max, step }]),
  )
export async function api(path, body, method) {
  const form = body instanceof FormData
  const res = await fetch('/api/' + path, {
    method: method || (body ? 'POST' : 'GET'),
    headers: body && !form ? { 'Content-Type': 'application/json' } : {},
    body: form ? body : JSON.stringify(body),
  })
  const data = await res.json().catch(() => null)
  if (!res.ok)
    throw new Error(
      typeof data?.detail === 'string' ? data.detail : 'Impossible de traiter cette demande.',
    )
  return data
}
export function IconButton({ title, children, className = '', ...props }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      className={'icon ' + className}
      {...props}
    >
      {children}
    </button>
  )
}
export function Badge({ value }) {
  return (
    <span className={'badge ' + value}>
      {pending({ status: value }) ? <LoaderCircle size={12} className="spin" /> : <i />}
      {status[value]}
    </span>
  )
}
export function Modal({ title, icon: Icon, children, close, wide = false }) {
  const ref = useRef()
  useEffect(() => {
    const el = ref.current
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      className={wide ? 'wide' : ''}
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <section>
        <header>
          <Icon size={18} />
          <h2>{title}</h2>
          <IconButton title="Fermer" onClick={close}>
            <X />
          </IconButton>
        </header>
        <div className="modalBody">{children}</div>
      </section>
    </dialog>
  )
}
export function saveFile(data, name, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
