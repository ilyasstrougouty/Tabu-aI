import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createTerrainGL } from './terrainGL'
import { score as format } from './common'
import './landscape.css'

const clamp = (x, a, b) => Math.max(a, Math.min(x, b))
const tau = Math.PI * 2
const empty = []
const initialView = () => ({ yaw: 0.645, pitch: 0.37, zoom: 1 })
const cols = 168
const rows = 128
const aspect = 1.31
const floorExtent = 1.06
const floorCells = 16

// This relief is a teaching aid for a high-dimensional search, not a surrogate
// fitted to a sparse sample. Only the trials have measured scores.
function relief(x, z) {
  const mound = (cx, cz, rx, rz, skew = 0) =>
    Math.exp(-(((x - cx + skew * (z - cz)) / rx) ** 2 + ((z - cz) / rz) ** 2))
  return (
    0.045 +
    0.88 * mound(0.1, -0.54, 0.285, 0.41, 0.12) +
    0.64 * mound(-0.68, -0.025, 0.33, 0.38, -0.22) +
    0.53 * mound(0.76, -0.25, 0.32, 0.41, 0.15) +
    0.39 * mound(0.16, 0.66, 0.37, 0.34, -0.25) +
    0.29 * mound(-0.68, 0.77, 0.26, 0.33) +
    0.32 * mound(-0.45, -0.78, 0.32, 0.32) +
    0.21 * mound(0.91, 0.72, 0.29, 0.34) +
    0.145 * mound(-0.12, 0.03, 0.27, 0.4) +
    0.028 * Math.sin(x * 8 - z * 4) * Math.cos(10 * z + x) +
    0.012 * Math.sin(17 * x + 3 * z) * Math.cos(12 * z)
  )
}

const terrain = Array.from({ length: (cols + 1) * (rows + 1) }, (_, i) => {
  const x = (2 * (i % (cols + 1))) / cols - 1
  const z = (2 * Math.floor(i / (cols + 1))) / rows - 1
  const h = relief(x, z)
  const dx = ((relief(x + 0.01, z) - relief(x - 0.01, z)) * 50) / aspect
  const dz = (relief(x, z + 0.01) - relief(x, z - 0.01)) * 50
  const light = (0.78 - 0.52 * dx + 0.35 * dz) / Math.hypot(dx, dz, 1)
  return { x, z, h, value: clamp(h + (0.78 - light) * 0.18, 0, 1) }
})

// Fit the orbit, not each angle's bounding box. Otherwise the model grows
// and shrinks whenever a corner swings through the center of the viewport.
const orbitRadius = floorExtent * Math.hypot(aspect, 1)
const envelope = new Float32Array(128)
for (const { x, z, h } of terrain) {
  const bin = Math.min(127, Math.floor((128 * Math.hypot(aspect * x, z)) / orbitRadius))
  envelope[bin] = Math.max(envelope[bin], h)
}

// Lookup tables for the ice-to-iris surface and its darker wire lattice.
const palettes = [
  [
    [246, 249, 255],
    [220, 236, 255],
    [188, 196, 255],
    [161, 142, 255],
    [137, 98, 249],
    [116, 65, 232],
  ],
  [
    [161, 197, 252],
    [81, 162, 255],
    [79, 70, 229],
    [108, 0, 246],
    [86, 15, 215],
    [58, 4, 167],
  ],
].map((stops) =>
  Array.from({ length: 256 }, (_, i) => {
    const n = ((stops.length - 1) * i) / 256,
      j = Math.floor(n)
    return stops[j].map((color, c) => color + (stops[j + 1][c] - color) * (n - j))
  }),
)

function projectView(view, w, h, measured, focus) {
  const { yaw, pitch, zoom } = view
  const sx = Math.sin(yaw),
    cx = Math.cos(yaw)
  const sy = Math.sin(pitch),
    cy = Math.cos(pitch)
  const zs = 0.95 * cy
  const width = 2 * orbitRadius
  const bottom = orbitRadius * sy
  const vertical = (x, z, y) => sy * (sx * x * aspect + cx * z) - y * zs
  let top = -bottom - 0.96 * zs
  if (!measured) {
    top = 0
    for (let i = 0; i < envelope.length; i++)
      top = Math.min(top, (-(i + 1) * bottom) / envelope.length - envelope[i] * zs)
  }
  const mobile = w < 430
  const padTop = mobile ? 44 : 32
  const padBottom = mobile && !measured ? 14 : 20
  const sizeH = Math.max(1, h - padTop - padBottom) / (bottom - top)
  const margins = measured ? Math.min(w * 0.26, 130) : mobile ? 44 : 78
  const sizeX = Math.min((w - margins) / width, sizeH * (measured ? 2.02 : 1.44))
  const sizeY = Math.min(sizeH, sizeX * 1.42)
  // Zoom into the winning trial. A centered zoom clips the summit immediately.
  const horizontal = (x, z) => cx * x * aspect - sx * z
  const middle = (bottom + top) / 2
  const shiftX = focus ? (zoom - 1) * horizontal(focus.x, focus.z) : 0
  const shiftY = focus
    ? (zoom - 1) * (vertical(focus.x, focus.z, focus.height ?? relief(focus.x, focus.z)) - middle)
    : 0
  const project = (x, z, y = 0) => ({
    x: w / 2 + (measured ? 0 : -6) + sizeX * (zoom * horizontal(x, z) - shiftX),
    y: (h + padTop - padBottom) / 2 + sizeY * (zoom * (vertical(x, z, y) - middle) - shiftY),
  })
  return { project, sx, cx, sy, cy }
}

// Render the projected mesh on the CPU for machines without WebGL. Painter
// order follows the camera, and screen-space derivatives anti-alias the grid.
function mesh(ctx, camera, ratio) {
  const { project, sx, cx } = camera
  const { width, height } = ctx.canvas
  const bitmap = ctx.createImageData(width, height)
  const data = bitmap.data
  const points = terrain.map(({ x, z, h, value }) => {
    const p = project(x, z, h)
    return { x: p.x * ratio, y: p.y * ratio, value: value * 255 }
  })
  const triangle = (a, b, c, parity) => {
    const ux = b.x - a.x,
      uy = b.y - a.y,
      vx = c.x - a.x,
      vy = c.y - a.y
    const det = ux * vy - uy * vx
    if (det <= 0.001) return
    const left = Math.max(0, Math.ceil(Math.min(a.x, b.x, c.x)))
    const right = Math.min(width - 1, Math.floor(Math.max(a.x, b.x, c.x)))
    const top = Math.max(0, Math.ceil(Math.min(a.y, b.y, c.y)))
    const bottom = Math.min(height - 1, Math.floor(Math.max(a.y, b.y, c.y)))
    const dudx = vy / det,
      dudy = -vx / det,
      dvdx = -uy / det,
      dvdy = ux / det
    const su = 1 / Math.sqrt(dudx * dudx + dudy * dudy)
    const sv = 1 / Math.sqrt(dvdx * dvdx + dvdy * dvdy)
    const stroke = 0.4 * ratio + 0.5
    for (let y = top; y <= bottom; y++) {
      let u = (left - a.x) * dudx + (y - a.y) * dudy
      let v = (left - a.x) * dvdx + (y - a.y) * dvdy
      for (let x = left; x <= right; x++, u += dudx, v += dvdx) {
        if (u < -0.0001 || v < -0.0001 || u + v > 1.0001) continue
        const dist = Math.min((parity & 1 ? 1 - u : u) * su, (parity & 2 ? 1 - v : v) * sv)
        const t = clamp(stroke - dist, 0, 1) * Math.min(1, 0.42 + 0.22 * Math.min(su, sv))
        const i = (a.value + u * (b.value - a.value) + v * (c.value - a.value)) | 0
        const fill = palettes[0][i],
          line = palettes[1][i]
        const offset = (y * width + x) * 4
        data[offset] = fill[0] + (line[0] - fill[0]) * t
        data[offset + 1] = fill[1] + (line[1] - fill[1]) * t
        data[offset + 2] = fill[2] + (line[2] - fill[2]) * t
        data[offset + 3] = 255
      }
    }
  }
  for (let j = 0; j < rows; j++) {
    const z = cx > 0 ? j : rows - 1 - j
    for (let i = 0; i < cols; i++) {
      const x = sx > 0 ? i : cols - 1 - i
      const k = z * (cols + 1) + x
      const parity = (x % 2) + 2 * (z % 2)
      triangle(points[k], points[k + 1], points[k + cols + 1], parity)
      triangle(points[k + cols + 2], points[k + cols + 1], points[k + 1], 3 - parity)
    }
  }
  ctx.putImageData(bitmap, 0, 0)
}

function segment(ctx, a, b, color, width = 1) {
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.beginPath()
  ctx.moveTo(a.x, a.y)
  ctx.lineTo(b.x, b.y)
  ctx.stroke()
}

function floor(ctx, { project, sx, cx }, w, axes, scales, metric) {
  ctx.save()
  ctx.globalCompositeOperation = 'destination-over'
  const sideX = Math.sign(sx) || 1
  const sideZ = Math.sign(cx) || 1
  const d = floorExtent
  for (let i = 0; i <= floorCells; i++) {
    const t = ((2 * i) / floorCells - 1) * d
    const stroke = i === 0 || i === floorCells ? '#90a1b9' : '#e5e7eb'
    segment(ctx, project(-d, t), project(d, t), stroke, 0.8)
    segment(ctx, project(t, -d), project(t, d), stroke, 0.8)
  }
  ctx.setLineDash([3, 5])
  for (let j = 1; j <= (scales ? 6 : 3); j++) {
    const h = j * 0.16
    segment(ctx, project(-d, -sideZ * d, h), project(d, -sideZ * d, h), '#d1d9e5', 0.8)
    segment(ctx, project(-sideX * d, -d, h), project(-sideX * d, d, h), '#d1d9e5', 0.8)
  }
  ctx.setLineDash([])
  const ox = -sideX * d,
    oz = sideZ * d
  segment(ctx, project(ox, oz), project(ox, oz, 0.96), '#90a1b9')
  for (let j = 0; j <= 8; j++) {
    const p = project(ox, oz, j * 0.12)
    segment(ctx, p, { x: p.x - 4, y: p.y }, '#90a1b9')
  }
  if (w >= 430 || scales) {
    ctx.fillStyle = '#1d293d'
    ctx.font = (w < 430 ? '9' : '11') + 'px "JetBrains Mono Variable",monospace'
    ctx.textAlign = 'center'
    const label = (text, a, b, offset) => {
      const angle = Math.atan((b.y - a.y) / (b.x - a.x))
      ctx.save()
      ctx.translate((a.x + b.x) / 2, (a.y + b.y) / 2)
      ctx.rotate(angle)
      ctx.fillText(text, 0, offset)
      ctx.restore()
    }
    const origin = project(sideX * d, sideZ * d)
    const axis = (i, a, reversed) => {
      if (!axes[i]) return
      let text = axes[i]
      if (scales) {
        const { lo, hi } = scales[i]
        const values = [lo, hi].map((v) =>
          v.toLocaleString('fr-FR', { maximumSignificantDigits: 5 }),
        )
        if (reversed) values.reverse()
        const width = Math.hypot(origin.x - a.x, origin.y - a.y)
        const full =
          lo === hi ? text + ' = ' + values[0] : values[0] + '  ' + text + '  ' + values[1]
        if (ctx.measureText(full).width < width - 12) text = full
        if (ctx.measureText(text).width > width - 8) return
      }
      label(text, a, origin, 16)
    }
    if (Math.abs(cx) > 0.32) axis(0, project(ox, oz), cx < 0)
    if (Math.abs(sx) > 0.34) axis(1, project(sideX * d, -sideZ * d), sx > 0)
    const top = project(ox, oz, 0.96)
    if (top.y > 19 && Math.abs(cx) > 0.32 && Math.abs(sx) > 0.34) {
      ctx.fillText('Score', top.x + 6, top.y - 11)
      if (scales) {
        const { lo, hi, normalize } = scales[2]
        const left = top.x < w / 2
        ctx.textAlign = left ? 'right' : 'left'
        const gap = left ? -8 : 8
        for (const value of new Set([lo, hi])) {
          const p = project(ox, oz, 0.12 + 0.84 * normalize(value))
          ctx.fillText(
            format(value, metric, 1),
            p.x + gap,
            p.y + 3,
            Math.max(12, Math.min(p.x, w - p.x) - 11),
          )
        }
      }
    }
  }
  ctx.restore()
}

const approach = [
  [-0.85, 0.78],
  [-0.63, 0.58],
  [-0.55, 0.27],
  [-0.38, 0.23],
  [-0.23, 0.29],
  [-0.12, 0.04],
  [0.02, -0.12],
  [-0.01, -0.31],
  [0.1, -0.54],
]
const depart = [
  [0.1, -0.54],
  [0.28, -0.43],
  [0.35, -0.2],
  [0.54, 0.03],
  [0.64, -0.04],
  [0.74, -0.22],
  [0.86, -0.54],
]
function along(points, t) {
  const u = clamp(t, 0, 0.99999) * (points.length - 1),
    i = Math.floor(u)
  return points[i].map((x, k) => x + (points[i + 1][k] - x) * (u - i))
}

function layout(trials, metric) {
  if (!trials.length) return []
  const min = metric === 'mae' || metric === 'rmse'
  const peak = trials.reduce((a, b) => ((min ? a.score > b.score : a.score < b.score) ? b : a))
  const path = trials.filter((t) => t.selected || t === peak)
  const best = path.indexOf(peak)
  const steps = new Map(
    path.map((t, i) => [
      t.step,
      i < best
        ? along(approach, i / best)
        : along(depart, (i - best) / Math.max(1, path.length - 1 - best)),
    ]),
  )
  return trials.map((trial) => {
    const selected = trial.selected || trial === peak
    const [cx, cz] = steps.get(trial.step) || [0, 0]
    const angle = trial.index * 2.39996
    const r = selected ? 0 : 0.22 + (0.27 * (trial.index % 7)) / 7
    const x = clamp(cx + r * Math.cos(angle), -0.94, 0.94)
    const z = clamp(cz + r * Math.sin(angle), -0.94, 0.94)
    return { trial, selected, x, z }
  })
}

// Normalize against the whole run, even while a prefix is being replayed.
// A constant dimension has one position at the center of the axis.
function measuredLayout(trials, axes) {
  const scales = [(t) => t.params[axes[0]] ?? 0, (t) => t.params[axes[1]] ?? 0, (t) => t.score].map(
    (read) => {
      const values = trials.map(read)
      const lo = Math.min(...values),
        hi = Math.max(...values)
      const normalize = (value) => (lo === hi ? 0.5 : (value - lo) / (hi - lo))
      return { lo, hi, normalize, at: (t) => normalize(read(t)) }
    },
  )
  const positions = trials.map((trial) => ({
    trial,
    selected: trial.selected,
    x: 1.8 * scales[0].at(trial) - 0.9,
    z: 1.8 * scales[1].at(trial) - 0.9,
    height: 0.12 + 0.84 * scales[2].at(trial),
  }))
  return { scales, positions }
}

function disc(ctx, p, r, fill, stroke, width = 1) {
  ctx.beginPath()
  ctx.arc(p.x, p.y, r, 0, tau)
  ctx.fillStyle = fill
  ctx.fill()
  if (stroke) {
    ctx.lineWidth = width
    ctx.strokeStyle = stroke
    ctx.stroke()
  }
}

// The raster lattice has a visible line on every second mesh vertex.
// Follow those edges through their midpoints, including their actual heights.
function winningCell(project, point, measured) {
  const extent = measured ? floorExtent : 1
  const dx = measured ? (2 * extent) / floorCells : 4 / cols
  const dz = measured ? (2 * extent) / floorCells : 4 / rows
  const x0 = Math.floor((point.x + extent) / dx) * dx - extent
  const z0 = Math.floor((point.z + extent) / dz) * dz - extent
  const locate = (x, z) => project(x, z, measured ? 0 : relief(x, z))
  const perimeter = [
    [0, 0],
    [0.5, 0],
    [1, 0],
    [1, 0.5],
    [1, 1],
    [0.5, 1],
    [0, 1],
    [0, 0.5],
  ].map(([u, v]) => {
    const p = locate(x0 + dx * u, z0 + dz * v)
    return p.x + ',' + p.y
  })
  return { d: 'M' + perimeter.join(' L') + ' Z', foot: locate(point.x, point.z) }
}

function bestPoint(points, metric) {
  const min = metric === 'mae' || metric === 'rmse'
  return points.reduce((a, b) =>
    (min ? a.trial.score > b.trial.score : a.trial.score < b.trial.score) ? b : a,
  )
}
function trace(ctx, project, positions, metric, activeIndex, w, h, measured) {
  const shown = positions.filter((p) => !activeIndex || p.trial.index <= activeIndex)
  const points = shown.map((p) => ({
    ...project(p.x, p.z, p.height ?? relief(p.x, p.z) + 0.012),
    trial: p.trial,
    selected: p.selected,
  }))
  if (!points.length) return { points }
  const best = bestPoint(points, metric)
  const cell = winningCell(project, shown[points.indexOf(best)], measured)
  // Keep the schematic pin just above the cell so it doesn't cover the mesh.
  // In measured mode the pin itself must remain at the exact score height.
  const pin = { x: best.x, y: measured ? best.y : best.y - 14 }
  best.pin = pin
  ctx.save()
  ctx.lineJoin = 'round'
  const path = points.filter((p) => p.selected)
  const route = shown.filter((p) => p.selected)
  if (measured) {
    const groups = new Map()
    ctx.setLineDash([2, 3])
    shown.forEach(({ x, z, height, trial }, i) => {
      const key = [x, z, height].join('|')
      if (!groups.has(key)) {
        const foot = project(x, z)
        segment(ctx, foot, points[i], '#51a2ff', 1.25)
        disc(ctx, foot, 2.3, '#4f46e5')
        groups.set(key, [])
      }
      points[i].group = groups.get(key)
      points[i].group.push(trial.index)
    })
    ctx.setLineDash([])
  }
  for (const p of points) {
    if (!p.selected && p !== best) disc(ctx, p, measured ? 3.75 : 2.5, '#fff', '#4f46e5', 1.2)
  }
  ctx.beginPath()
  route.forEach((p, i) => {
    if (!i) {
      ctx.moveTo(path[0].x, path[0].y)
      return
    }
    if (measured) {
      ctx.lineTo(path[i].x, path[i].y)
      return
    }
    const prev = route[i - 1]
    const steps = Math.ceil(42 * Math.hypot(p.x - prev.x, p.z - prev.z))
    for (let j = 1; j <= steps; j++) {
      const t = j / steps
      const x = prev.x * (1 - t) + p.x * t,
        z = prev.z * (1 - t) + p.z * t
      const pos = project(x, z, relief(x, z) + 0.012)
      ctx.lineTo(pos.x, pos.y)
    }
  })
  ctx.strokeStyle = '#fff'
  ctx.lineWidth = 4.5
  ctx.stroke()
  ctx.strokeStyle = '#0f172b'
  ctx.lineWidth = 2.25
  ctx.stroke()
  for (const p of path) {
    if (p !== best) disc(ctx, p, path.length < 24 ? 4 : 2.5, '#0f172b', '#fff', 1.75)
  }
  if (activeIndex && points.at(-1) !== best)
    disc(ctx, points.at(-1), 7, '#ffffff30', '#0f172b', 1.5)
  ctx.restore()
  const label = {
    x: clamp(pin.x + 38, 8, w - 166),
    y: measured ? 6 : clamp(pin.y - 46, 6, h - 32),
  }
  if (label.x < pin.x + 8 && label.y > pin.y - 34) label.x = Math.max(8, pin.x - 168)
  const anchor = { x: label.x + 8, y: label.y + 17 }
  const visible = pin.x >= 0 && pin.x <= w && pin.y >= 0 && pin.y <= h
  if (visible) {
    if (measured) ctx.setLineDash([3, 4])
    segment(ctx, pin, anchor, '#1d293d')
    ctx.setLineDash([])
  }
  return { points, winner: { ...cell, pin, visible, label, trial: best.trial } }
}

export default function Landscape({
  trials = empty,
  metric,
  resetKey,
  zoom = 1,
  activeIndex,
  onSelect,
  measured = false,
  finalResult = false,
  revealWinner = false,
}) {
  const canvas = useRef(null)
  const grid = useRef(null)
  const surface = useRef(null)
  const gpu = useRef(null)
  const [contextVersion, setContextVersion] = useState(0)
  const hitPoints = useRef([])
  const drag = useRef(null)
  const [view, setView] = useState(initialView)
  const target = useRef(view)
  const frame = useRef(null)
  const updateCamera = (next) => {
    target.current = next
    if (frame.current !== null) return
    frame.current = requestAnimationFrame(() => {
      frame.current = null
      setView(target.current)
    })
  }
  const [size, setSize] = useState([0, 0])
  const [winner, setWinner] = useState(null)
  const [hover, setHover] = useState(null)
  const [w, h] = size
  const cache = useRef(null)
  const { axes, scatter, positions } = useMemo(() => {
    const axes = Object.keys(trials[0]?.params || {})
    const scatter = measured && trials.length ? measuredLayout(trials, axes) : null
    return { axes, scatter, positions: scatter?.positions ?? layout(trials, metric) }
  }, [trials, metric, measured])
  useLayoutEffect(() => {
    const el = surface.current
    const init = () => {
      try {
        gpu.current = createTerrainGL(el, terrain, palettes, cols, rows, aspect)
      } catch {
        gpu.current = null
      }
    }
    const lost = (e) => {
      e.preventDefault()
      gpu.current = null
      setContextVersion((v) => v + 1)
    }
    const restored = () => {
      init()
      setContextVersion((v) => v + 1)
    }
    el.addEventListener('webglcontextlost', lost)
    el.addEventListener('webglcontextrestored', restored)
    init()
    return () => {
      cancelAnimationFrame(frame.current)
      el.removeEventListener('webglcontextlost', lost)
      el.removeEventListener('webglcontextrestored', restored)
      gpu.current?.dispose()
      gpu.current = null
    }
  }, [])
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setSize([entry.contentRect.width, entry.contentRect.height]),
    )
    observer.observe(canvas.current)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    target.current = initialView()
    setView(target.current)
    setHover(null)
  }, [resetKey, measured])
  useEffect(() => {
    const el = canvas.current
    const wheel = (e) => {
      e.preventDefault()
      setHover(null)
      const v = target.current
      updateCamera({ ...v, zoom: clamp(v.zoom * Math.exp(-e.deltaY * 0.001), 0.6, 2.5) })
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [])
  useLayoutEffect(() => {
    if (w < 65 || h < 65) return
    // Never resize on drag or release. Use the same pixel budget throughout.
    const accelerated = !!gpu.current && !measured
    const ratio = Math.min(2.5, Math.max(2, devicePixelRatio), Math.sqrt(6400000 / (w * h)))
    const ctx = canvas.current.getContext('2d')
    const focus = view.zoom * zoom > 1 && positions.length ? bestPoint(positions, metric) : null
    const camera = projectView(
      { ...view, zoom: clamp(view.zoom * zoom, 0.55, 2.8) },
      w,
      h,
      measured,
      focus,
    )
    const key = [
      w,
      h,
      view.yaw,
      view.pitch,
      view.zoom,
      zoom,
      ratio,
      contextVersion,
      ...axes,
      measured,
      metric,
      focus?.x,
      focus?.z,
      focus?.height,
      scatter?.scales.map((s) => [s.lo, s.hi]),
    ].join('|')
    if (cache.current !== key) {
      const layer = grid.current
      const base = layer.getContext('2d')
      const width = Math.round(w * ratio),
        height = Math.round(h * ratio)
      if (layer.width !== width || ctx.canvas.width !== width)
        ctx.canvas.width = layer.width = width
      if (layer.height !== height || ctx.canvas.height !== height)
        ctx.canvas.height = layer.height = height
      surface.current.hidden = !accelerated
      if (measured || accelerated) {
        base.resetTransform()
        base.clearRect(0, 0, width, height)
        if (accelerated) gpu.current.draw(camera, w, h, ratio)
      } else mesh(base, camera, ratio)
      base.setTransform(ratio, 0, 0, ratio, 0, 0)
      floor(base, camera, w, axes, scatter?.scales, metric)
      cache.current = key
    }
    ctx.resetTransform()
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
    ctx.scale(ratio, ratio)
    const { points, winner } = trace(
      ctx,
      camera.project,
      positions,
      metric,
      activeIndex,
      w,
      h,
      measured,
    )
    hitPoints.current = points
    setWinner(winner)
  }, [axes, scatter, positions, metric, activeIndex, w, h, view, zoom, contextVersion, measured])
  const find = (e) => {
    const rect = canvas.current.getBoundingClientRect()
    const x = e.clientX - rect.left,
      y = e.clientY - rect.top
    let found = null,
      closest = 11
    for (const p of hitPoints.current) {
      const d = Math.min(
        Math.hypot(p.x - x, p.y - y),
        p.pin ? Math.hypot(p.pin.x - x, p.pin.y - y) : Infinity,
      )
      if (d < closest || (d === closest && p.trial.index === activeIndex)) {
        found = p
        closest = d
      }
    }
    return found
  }
  const move = (e) => {
    const start = drag.current
    if (!start) {
      setHover(find(e))
      return
    }
    const dx = e.clientX - start.x,
      dy = e.clientY - start.y
    if (Math.hypot(dx, dy) < 4 && !start.moved) return
    start.moved = true
    setHover(null)
    updateCamera({
      ...start.view,
      yaw: start.view.yaw + dx * 0.007,
      pitch: clamp(start.view.pitch + dy * 0.005, 0.12, 1.4),
    })
  }
  const rotate = (e) => {
    const directions = {
      ArrowRight: [0.1, 0],
      ArrowLeft: [-0.1, 0],
      ArrowUp: [0, -0.08],
      ArrowDown: [0, 0.08],
    }
    const direction = directions[e.key]
    if (!direction) return
    e.preventDefault()
    setHover(null)
    const v = target.current
    updateCamera({
      ...v,
      yaw: v.yaw + direction[0],
      pitch: clamp(v.pitch + direction[1], 0.12, 1.4),
    })
  }
  return (
    <div className="tt-landscape" data-final={finalResult}>
      <canvas className="tt-grid" ref={grid} aria-hidden="true" />
      <canvas className="tt-surface" ref={surface} aria-hidden="true" />
      <canvas
        ref={canvas}
        tabIndex={0}
        role="img"
        onKeyDown={rotate}
        aria-label={
          (measured ? 'Essais mesurés en 3D. ' : 'Relief illustratif de la recherche en 3D. ') +
          'Faites glisser ou utilisez les flèches pour tourner, et la molette pour zoomer.'
        }
        style={{ cursor: hover ? 'pointer' : undefined }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = { x: e.clientX, y: e.clientY, view: target.current }
        }}
        onPointerMove={move}
        onPointerUp={(e) => {
          if (drag.current && !drag.current.moved) {
            const p = find(e)
            if (p) {
              onSelect?.(p.trial.index)
              setHover(p)
            }
          }
          drag.current = null
        }}
        onPointerLeave={() => setHover(null)}
        onPointerCancel={() => {
          drag.current = null
          setHover(null)
        }}
      />
      {winner && (
        <svg className="tt-win-overlay" aria-hidden="true">
          <line
            x1={winner.foot.x}
            y1={winner.foot.y}
            x2={winner.pin.x}
            y2={winner.pin.y}
            stroke="#0f172b"
            strokeWidth="2.5"
          />
          <line
            x1={winner.foot.x}
            y1={winner.foot.y}
            x2={winner.pin.x}
            y2={winner.pin.y}
            stroke="var(--marker)"
            strokeWidth="1.3"
          />
          {finalResult && (
            <path
              className="tt-winning-cell"
              d={winner.d}
              pathLength="1"
              data-reveal={revealWinner}
              data-trial={winner.trial.index}
            />
          )}
          <circle
            cx={winner.pin.x}
            cy={winner.pin.y}
            r="7"
            fill="#fff"
            stroke="#0f172b"
            strokeWidth="1.5"
          />
          <circle cx={winner.pin.x} cy={winner.pin.y} r="5" fill="var(--marker)" />
        </svg>
      )}
      {winner?.visible && (
        <div className="tt-peak" style={{ left: winner.label.x, top: winner.label.y }}>
          {finalResult ? 'Meilleur' : 'En tête'} <span>·</span> {format(winner.trial.score, metric)}
        </div>
      )}
      {hover && (
        <div
          className="tt-point"
          style={{ left: clamp(hover.x + 12, 4, w - 204), top: clamp(hover.y - 70, 4, h - 145) }}
        >
          <strong>
            Essai {hover.trial.index} <span>{format(hover.trial.score, metric)}</span>
          </strong>
          {hover.group?.length > 1 && <div>{hover.group.length} essais superposés</div>}
          {Object.entries(hover.trial.params).map(([key, value]) => (
            <div key={key}>
              {key} <b>{value}</b>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
