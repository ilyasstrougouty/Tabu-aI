import React, { useEffect, useRef } from 'react'
import { ArrowRight, GraduationCap } from 'lucide-react'
import './welcome.css'

const authors = [
  'Ilyass Trougouty',
  'Aymane Ouabdelmoumen',
  'Amine Oubouisk',
  'Maafi Mouad',
  'Abdallah Hamzane',
]

// A schematic search space. Each vertex rises from the same flat grid.
function LandscapeIntro() {
  const ref = useRef(null)
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    const start = performance.now()
    let frame
    function draw(now) {
      cancelAnimationFrame(frame)
      const t = motion.matches ? 1 : Math.min(1, Math.max(0, (now - start) / 1400))
      const rise = 1 - (1 - t) ** 3
      const { clientWidth: w, clientHeight: h } = canvas
      const scale = Math.min(devicePixelRatio, 2)
      if (canvas.width !== Math.round(w * scale) || canvas.height !== Math.round(h * scale)) {
        canvas.width = Math.round(w * scale)
        canvas.height = Math.round(h * scale)
      }
      ctx.setTransform(scale, 0, 0, scale, 0, 0)
      ctx.clearRect(0, 0, w, h)
      const compact = w < 760
      const cols = Math.ceil(w / (compact ? 10 : 17))
      const rows = compact ? 23 : 38
      const peak = (x, z, cx, cz, radius) =>
        Math.exp(-(((x - cx) / radius) ** 2 + ((z - cz) / 0.32) ** 2))
      function project(u, z) {
        const x = 0.5 + (u - 0.5) * (1 + z * 0.33)
        const y =
          0.44 * peak(x, z, 0.065, 0.41, 0.115) +
          0.24 * peak(x, z, 0.23, 0.73, 0.108) +
          0.56 * peak(x, z, 0.905, 0.36, 0.108) +
          0.19 * peak(x, z, 0.735, 0.69, 0.095) +
          0.18 * peak(x, z, 1.045, 0.87, 0.14) +
          0.045 * Math.sin(x * 12 + 4 * z) * Math.sin(z * 5)
        return [x * w, h * (0.655 + 0.37 * z - rise * y)]
      }
      const color = ctx.createLinearGradient(0, h * 0.19, 0, h)
      color.addColorStop(0, '#8a43fa')
      color.addColorStop(0.45, '#baaaff')
      color.addColorStop(0.78, '#c7e0ff')
      color.addColorStop(1, '#fff')
      const ink = ctx.createLinearGradient(0, h * 0.24, 0, h)
      ink.addColorStop(0, '#560ada')
      ink.addColorStop(0.54, '#7c58f8')
      ink.addColorStop(0.84, '#77b2fe')
      ink.addColorStop(1, '#ffffff')
      ctx.fillStyle = color
      ctx.strokeStyle = ink
      ctx.lineWidth = compact ? 0.6 : 0.85
      let row = Array.from({ length: cols + 1 }, (_, i) => project(i / cols, 0))
      for (let j = 1; j <= rows; j++) {
        const next = row.map((_, i) => project(i / cols, j / rows))
        ctx.beginPath()
        for (const p of row) ctx.lineTo(...p)
        for (let i = cols; i >= 0; i--) ctx.lineTo(...next[i])
        ctx.closePath()
        ctx.fill()
        ctx.beginPath()
        for (const p of row) ctx.lineTo(...p)
        for (let i = 0; i <= cols; i++) {
          ctx.moveTo(...row[i])
          ctx.lineTo(...next[i])
        }
        ctx.stroke()
        row = next
      }
      if (!compact && t > 0.38) {
        const path = [
          [0.644, 0.82],
          [0.685, 0.74],
          [0.72, 0.73],
          [0.739, 0.59],
          [0.778, 0.55],
          [0.81, 0.49],
          [0.833, 0.41],
          [0.863, 0.34],
        ].map((p) => project(...p))
        const step = Math.min(1, (t - 0.38) / 0.62) * (path.length - 1)
        ctx.lineWidth = 2
        ctx.strokeStyle = '#281256'
        ctx.beginPath()
        ctx.moveTo(...path[0])
        for (let i = 1; i < path.length; i++) {
          const f = Math.min(1, Math.max(0, step - i + 1))
          ctx.lineTo(...path[i].map((v, k) => path[i - 1][k] * (1 - f) + v * f))
          if (f < 1) break
        }
        ctx.stroke()
        path.forEach(([x, y], i) => {
          if (i > step) return
          const last = i === path.length - 1
          ctx.beginPath()
          ctx.arc(x, y, last ? 7 : 4, 0, Math.PI * 2)
          ctx.fillStyle = last ? '#00d492' : '#281256'
          ctx.fill()
          ctx.strokeStyle = '#fff'
          ctx.stroke()
        })
      }
      if (t < 1) frame = requestAnimationFrame(draw)
    }
    const redraw = () => draw(performance.now())
    const resize = new ResizeObserver(redraw)
    resize.observe(canvas)
    motion.addEventListener('change', redraw)
    return () => {
      cancelAnimationFrame(frame)
      resize.disconnect()
      motion.removeEventListener('change', redraw)
    }
  }, [])
  return <canvas className="introTerrain" ref={ref} aria-hidden="true" />
}

export function Welcome() {
  return (
    <div className="welcome">
      <section className="introHero" aria-labelledby="intro-title">
        <LandscapeIntro />
        <div className="introCopy">
          <div className="introModule">
            <GraduationCap size={18} /> Projet académique
          </div>
          <h1 id="intro-title">
            Bienvenue sur
            <span className="introName">
              Tabu <em>AI</em>
            </span>
          </h1>
          <p>
            Module d’optimisation combinatoire
            <br />
            et heuristique
          </p>
          <a className="introLink" href="#experience">
            Explorer le projet <ArrowRight size={19} />
          </a>
        </div>
      </section>
      <footer className="introTeam">
        <h2>Réalisé par</h2>
        <ul>
          {authors.map((name) => (
            <li key={name}>{name}</li>
          ))}
        </ul>
      </footer>
    </div>
  )
}
