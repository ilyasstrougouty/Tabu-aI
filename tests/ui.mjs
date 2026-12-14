import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { setTimeout as wait } from 'node:timers/promises'
import { chromium } from 'playwright'

// Give the UI a fresh server with disposable data. Never write to the real workspace history.
const temp = mkdtempSync(join(tmpdir(), 'tabutune-ui-'))
const port = String(20000 + Math.floor(Math.random() * 20000))
const root = 'http://127.0.0.1:' + port
const server = spawn(process.env.PYTHON || 'python', ['start.py'], {
  env: { ...process.env, PORT: port, TABUTUNE_DATA_DIR: temp, TABUTUNE_MLFLOW: '0' },
  windowsHide: true,
  stdio: ['ignore', 'ignore', 'inherit'],
})
let browser
try {
  for (let i = 0; i < 200; i++) {
    if (server.exitCode !== null) throw Error('Server failed to start')
    if (
      await fetch(root)
        .then((r) => r.ok)
        .catch(() => false)
    )
      break
    await wait(200)
  }
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' })
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(14000)
  const click = async (name) => page.getByRole('button', { name, exact: true }).click()
  const complete = () => page.locator('.completed').first().waitFor({ timeout: 40000 })
  await page.goto(root)
  await page.getByRole('heading', { name: 'Bienvenue sur Tabu AI' }).waitFor()
  assert.equal(await page.locator('.introTeam li').count(), 5)
  await page.getByRole('link', { name: 'Explorer le projet' }).click()
  await complete()
  await page.locator('.tt-peak').waitFor()
  await page.evaluate(() => document.fonts.ready)
  mkdirSync('tmp', { recursive: true })
  for (const [width, height] of [
    [1440, 900],
    [1280, 720],
    [960, 820],
    [390, 844],
    [320, 600],
    [1366, 768],
  ]) {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(350)
    await page.screenshot({ path: 'tmp/screen' + width + '.png' })
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'Horizontal overflow ' + width,
    )
  }
  console.log('Screenshots and layout checks passed')
  async function dragCheck(tab, name) {
    const graph = tab.locator('.tt-landscape')
    const { x, y, width, height } = await graph.boundingBox()
    const sizes = () =>
      graph
        .locator('canvas:visible')
        .evaluateAll((canvases) => canvases.map((el) => [el.width, el.height]))
    const cell = graph.locator('.tt-winning-cell')
    const first = await cell.getAttribute('d')
    const before = await sizes()
    const accelerated = await graph.locator('.tt-surface').isVisible()
    if (name === 'fallback') assert.equal(accelerated, false)
    const draw = async () => {
      await tab.evaluate(async () => {
        for (let f = 0; f < 4; f++) await new Promise(requestAnimationFrame)
      })
    }
    await tab.mouse.move(x + 0.32 * width, y + 0.36 * height)
    await tab.mouse.down()
    await tab.mouse.move(x + 0.49 * width, y + 0.59 * height, { steps: 12 })
    await draw()
    assert.notEqual(await cell.getAttribute('d'), first)
    assert.deepEqual(await sizes(), before, 'Drag changed the rendering resolution')
    const during = await graph.screenshot({ path: 'tmp/' + name + '-moving.png' })
    await tab.mouse.up()
    await draw()
    const after = await graph.screenshot({ path: 'tmp/' + name + '-still.png' })
    assert.deepEqual(await sizes(), before)
    assert.ok(during.equals(after), 'Releasing the pointer changed the rendered pixels')
    console.log(
      name,
      accelerated ? 'WebGL 2' : 'Canvas 2D',
      before,
      'drag and release are identical',
    )
    await tab.getByRole('button', { name: 'Recentrer' }).click()
    await draw()
  }
  await dragCheck(page, 'terrain')
  const fallback = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  await fallback.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (mode, ...args) {
      return mode === 'webgl2' ? null : getContext.call(this, mode, ...args)
    }
  })
  await fallback.goto(root + '/#experience')
  await fallback.locator('.tt-peak').waitFor()
  await fallback.evaluate(() => document.fonts.ready)
  await dragCheck(fallback, 'fallback')
  await fallback.close()
  await click('Mesures')
  await page.waitForTimeout(250)
  await page.screenshot({ path: 'tmp/measures.png' })
  await dragCheck(page, 'measured')
  await page.locator('.winnerLink').click()
  await page.locator('.guide').waitFor()
  assert.equal(await page.getByLabel('Parcours des essais').inputValue(), '36')
  await page.keyboard.press('Escape')
  await click('Schéma')
  await click('Comprendre la 3D')
  await page.getByText('Initialisation', { exact: true }).waitFor()
  await page.screenshot({ path: 'tmp/guide.png' })
  await page.locator('.guide button').click()
  assert.equal(await page.getByLabel('Parcours des essais').inputValue(), '2')
  await page.keyboard.press('Escape')
  await click('Lire le parcours')
  await page.waitForTimeout(900)
  await click('Pause')
  assert.ok(Number(await page.getByLabel('Parcours des essais').inputValue()) > 2)
  await click('Zoom avant')
  await click('Recentrer')
  await page.getByLabel('Filtrer les essais').selectOption('tabu')
  assert.ok((await page.locator('tbody tr').count()) > 0)
  await click('Exporter')
  const download = page.waitForEvent('download')
  await click('Tous les essais · CSV')
  assert.match((await download).suggestedFilename(), /csv$/)
  await click('Nouvelle expérience')
  await page.getByRole('dialog').locator('input').fill('Essai local')
  await click('Configurer l’expérience')
  await click('Importer un CSV')
  const csv = [
    'a,b,target',
    ...Array.from({ length: 50 }, (_, i) => [i, i % 2 ? 'A' : 'B', i * 2].join(',')),
  ].join('\n')
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'demo.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  await page.getByLabel('Colonne cible').waitFor()
  assert.equal(await page.getByLabel('Métrique').inputValue(), 'rmse')
  await page.getByLabel('Modèle', { exact: true }).selectOption('tree')
  await page.getByLabel('Budget d’essais').fill('5')
  await click('Paramètres avancés')
  await page.getByLabel('Durée taboue (étapes)').fill('2')
  await click('Terminé')
  await click('Lancer la recherche')
  await complete()
  assert.equal(await page.locator('tbody tr').count(), 5)
  await click('Comparer')
  await page.getByLabel('Répétitions').selectOption('2')
  await page.getByText('Lancer la comparaison', { exact: false }).click()
  await page.locator('.comparison').waitFor()
  assert.equal(await page.locator('.comparison tbody tr').count(), 3)
  await page.getByLabel('Parcours', { exact: true }).selectOption('5')
  await page.getByRole('heading', { name: 'Grid Search' }).waitFor()
  await page.reload()
  await page.locator('.comparison').waitFor()
  await click('Historique')
  await page.getByText('Random Forest · Digits').click()
  await page.locator('.current').getByText('Random Forest · Digits').waitFor()
  await page.locator('.comparison').waitFor({ state: 'detached' })
  assert.equal(await page.getByLabel('Budget d’essais').inputValue(), '36')
  // Reproduce the 32-trial Wine run, including the first perfect validation score.
  const { runs } = await (await fetch(root + '/api/bootstrap')).json()
  const original = runs.find((r) => r.config.budget === 36 && r.config.dataset === 'digits')
  assert.equal(await page.locator('.scoreChange small').textContent(), 'Essai 1 · 72,50 %')
  assert.equal(await page.locator('.valueRow strong').textContent(), '96,39 %')
  assert.equal(await page.locator('.testScore b').textContent(), '98,33 %')
  const verified = await (
    await fetch(root + '/api/runs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...original.config, dataset: 'wine', ranges: {}, budget: 32 }),
    })
  ).json()
  assert.ok(verified.id)
  await page.reload()
  await complete()
  assert.equal(await page.locator('.valueRow strong').textContent(), '100,00 %')
  assert.equal(await page.locator('.testScore b').textContent(), '94,44 %')
  assert.equal(await page.locator('.tt-winning-cell').getAttribute('data-trial'), '24')
  await page.locator('.best').screenshot({ path: 'tmp/wine-score.png' })
  assert.match(await page.locator('.taskHint').innerText(), /Classification recommandée/)
  await click('Régression')
  await page.locator('.config .taskWarning').waitFor()
  await click('Utiliser Classification')
  assert.equal(await page.getByLabel('Métrique').inputValue(), 'accuracy')
  await page.getByLabel('Jeu de données', { exact: true }).selectOption('diabetes')
  assert.match(await page.locator('.taskHint').innerText(), /Régression recommandée/)
  assert.equal(await page.getByLabel('Métrique').inputValue(), 'rmse')
  await page.getByLabel('Jeu de données', { exact: true }).selectOption('friedman')
  assert.match(await page.locator('.taskHint').innerText(), /Régression recommandée/)
  assert.equal(await page.getByLabel('Métrique').inputValue(), 'rmse')
  assert.deepEqual(errors, [])
  console.log('3D guide, playback, export, CSV, training, comparison and saved history passed')
} finally {
  if (browser) await browser.close()
  server.kill()
  if (server.exitCode === null && server.signalCode === null)
    await new Promise((resolve) => server.once('exit', resolve))
  rmSync(temp, { recursive: true, force: true, maxRetries: 4 })
}
