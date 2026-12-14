import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { chromium } from 'playwright'

// Train a demo in a disposable workspace before opening the page. Loading its
// saved result must behave differently from completing a newly submitted run.
const temp = mkdtempSync(join(tmpdir(), 'tabutune-motion-'))
const port = String(20000 + Math.floor(Math.random() * 20000))
const root = 'http://127.0.0.1:' + port
const server = spawn(process.env.PYTHON || 'python', ['start.py'], {
  env: { ...process.env, PORT: port, TABUTUNE_DATA_DIR: temp, TABUTUNE_MLFLOW: '0' },
  windowsHide: true,
  stdio: ['ignore', 'ignore', 'inherit'],
})

async function savedRun() {
  for (let i = 0; i < 250; i++) {
    if (server.exitCode !== null) throw Error('Server failed to start')
    const runs = await fetch(root + '/api/runs')
      .then((r) => r.json())
      .catch(() => [])
    if (runs[0]?.status === 'failed') throw Error(runs[0].error)
    if (runs[0]?.status === 'completed')
      return fetch(root + '/api/runs/' + runs[0].id).then((r) => r.json())
    await wait(200)
  }
  throw Error('No completed demo run')
}

// Preserve the real API shape and trial parameters. Control scores and polling
// boundaries so ties, regressions and records inside a batch are deterministic.
const scores = [0.8125, 0.8125, 0.75, 0.875, 0.8125, 0.9375, 0.9375]
function snapshot(saved, id, count, status) {
  const run = saved.result.runs[0]
  const trials = scores.slice(0, count).map((score, i) => ({
    ...run.trials[i],
    score,
    bestScore: Math.max(...scores.slice(0, i + 1)),
    selected: [0, 3, 5].includes(i),
  }))
  const bestScore = trials.at(-1)?.bestScore ?? null
  const best = trials.find((t) => t.score === bestScore)
  const done = status === 'completed'
  return {
    ...saved,
    id,
    status,
    bestScore,
    completedTrials: count,
    progress: count / scores.length,
    config: { ...saved.config, budget: scores.length },
    result: done ? { ...saved.result, runs: [{ ...run, trials, best }] } : null,
    live: done ? [] : trials.map((trial) => ({ method: run.method, repeat: run.repeat, trial })),
  }
}

let browser
try {
  const saved = await savedRun()
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' })
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'no-preference',
  })
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  // Record actual CSS starts so a fast animation finishing between assertions
  // is still observed, including one triggered accidentally during hydration.
  await page.addInitScript(() => {
    window.motionLog = { launch: 0, digits: [], winners: [] }
    document.addEventListener('animationstart', ({ animationName, target }) => {
      if (animationName === 'launch-enter' && target.closest('.launch[aria-busy=true]'))
        window.motionLog.launch++
      if (animationName === 'record-digit' && target.closest('.valueRow strong'))
        window.motionLog.digits.push(target.textContent.trim())
      if (animationName === 'tt-reveal-winner')
        window.motionLog.winners.push(target.getAttribute('data-trial'))
    })
  })
  const motion = async () =>
    page.evaluate(async () => {
      for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame)
      return window.motionLog
    })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const launch = page.locator('.launch')
  const cell = page.locator('.tt-winning-cell')
  const noMotion = { launch: 0, digits: [], winners: [] }
  await page.goto(root + '/#experience')
  await page.locator('.completed').waitFor()
  await cell.waitFor()
  assert.equal(await cell.getAttribute('data-trial'), String(saved.result.runs[0].best.index))
  assert.deepEqual(await motion(), noMotion, 'Loading history should be quiet')
  await button('Lire le parcours').click()
  await page.waitForFunction(
    () => +document.querySelector('[aria-label="Parcours des essais"]').value >= 4,
  )
  await button('Pause').click()
  assert.deepEqual(await motion(), noMotion, 'Playback is not live training')

  let id, current, hold
  await page.route('**/api/runs', async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    await hold
    await route.fulfill({ status: 202, json: snapshot(saved, id, 0, 'queued') })
  })
  await page.route('**/api/runs/motion-*', (route) => route.fulfill({ json: current }))

  async function submit(key, fast = false) {
    id = 'motion-' + key
    current = fast
      ? snapshot(saved, id, scores.length, 'completed')
      : snapshot(saved, id, 1, 'running')
    await page.getByLabel('Budget d’essais').fill(String(scores.length))
    const initialButton = await launch.elementHandle()
    let release
    hold = new Promise((resolve) => {
      release = resolve
    })
    const request = page.waitForRequest(
      (r) => r.method() === 'POST' && r.url() === root + '/api/runs',
    )
    await button('Lancer la recherche').click()
    await request
    // The POST is still blocked. A slow server must not delay feedback.
    try {
      await page.locator('.launch[aria-busy=true]').waitFor({ timeout: 1500 })
      assert.equal(
        await initialButton.evaluate((el) => el === document.querySelector('.launch')),
        true,
      )
      assert.equal(await launch.getAttribute('aria-label'), 'Recherche en cours')
      assert.match(await launch.innerText(), /Recherche en cours/i)
      assert.ok(await launch.isDisabled())
    } finally {
      release()
    }
    await page.locator('.progress').waitFor()
    assert.ok(await button('Arrêter').isVisible())
    assert.ok(await button('Arrêter').isEnabled())
  }
  async function running(count) {
    current = snapshot(saved, id, count, 'running')
    await page
      .locator('.progress')
      .getByText(count + ' / 7 essais', { exact: true })
      .waitFor()
    assert.match(await launch.innerText(), /Recherche en cours/i)
  }
  async function completion() {
    current = snapshot(saved, id, scores.length, 'completed')
    await page.locator('.completed').waitFor()
    await button('Lancer la recherche').waitFor()
    await page.locator('.tt-winning-cell[data-trial="6"]').waitFor()
    assert.match(await page.locator('.valueRow strong').textContent(), /93,75/)
  }

  await submit('stepwise')
  await running(1)
  const started = { ...noMotion, launch: 1 }
  assert.deepEqual(await motion(), started, 'The first score establishes the baseline')
  await running(3)
  assert.deepEqual(await motion(), started, 'A tie or a worse trial must not move digits')
  await running(5)
  assert.equal(
    await cell.count(),
    0,
    'The temporary leader must not receive the final cell highlight',
  )
  const batch = await motion()
  assert.deepEqual(batch.digits.sort(), ['0', '5', '7'], '81,25 → 87,50 keeps the first 8 still')
  assert.deepEqual(batch.winners, [], 'A live record is not the final winner')
  await page.waitForResponse((r) => r.url() === root + '/api/runs/' + id)
  assert.deepEqual((await motion()).digits.sort(), batch.digits, 'Repeated poll replayed a record')
  await completion()
  const completed = await motion()
  assert.deepEqual(completed.digits.slice(3).sort(), ['3', '5', '7', '9'])
  assert.deepEqual(
    completed.winners,
    ['6'],
    'Final highlight should follow the best trial, not the last',
  )
  assert.equal(completed.launch, 1)

  await submit('fast', true)
  await completion()
  const fast = await motion()
  assert.ok(fast.digits.length > completed.digits.length, 'Fast search lost its improvements')
  assert.deepEqual(fast.winners, ['6', '6'])
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await submit('reduced')
  await running(1)
  await completion()
  assert.deepEqual(
    await motion(),
    fast,
    'Reduced motion should keep the final values and static winner',
  )
  assert.deepEqual(errors, [])
  console.log('Launch, record digits, winning cell, history, playback and reduced motion passed')
} finally {
  if (browser) await browser.close()
  server.kill()
  if (server.exitCode === null && server.signalCode === null)
    await new Promise((resolve) => server.once('exit', resolve))
  rmSync(temp, { recursive: true, force: true, maxRetries: 4 })
}
