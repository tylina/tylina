import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { mkdir, writeFile } from 'node:fs/promises'
import { measureWorkerIsolates } from './isolate-memory.mjs'
import { createBenchmarkReport, writeBenchmarkReport } from '../lib/report.mjs'
import { parseSampleCount, createValueSummary } from '../lib/statistics.mjs'

const require = createRequire(new URL('../../apps/web/package.json', import.meta.url))
const { chromium, expect } = require('@playwright/test')
const { zipSync, strToU8 } = require('fflate')
const base = process.env.TYLINA_WEB_BENCHMARK_URL ?? 'http://127.0.0.1:4181/'
const rounds = parseSampleCount(process.env.TYLINA_WEB_BENCHMARK_ROUNDS, { defaultValue: 5 })
const captureHeap = process.env.TYLINA_WEB_HEAP_SNAPSHOTS === '1'
const output = resolve(process.env.TYLINA_WEB_BENCHMARK_OUTPUT ?? '.benchmarks/web-local-workspace-memory.json')
const fixtures = Array.from({ length: 4 }, (_, index) => {
  const bytes = Buffer.alloc(2 * 1024 ** 2)
  for (let offset = 0; offset < bytes.length; offset++) bytes[offset] = (offset * 17 + index * 31) % 256
  const source = `= Local memory ${index}\nOriginal document.`
  return { name: `Memory-${index}`, source, expected: source, bytes,
    hash: createHash('sha256').update(bytes).digest('hex') }
})
const samples = [], errors = [], startedAt = Date.now()
const browser = await chromium.launch({ headless: Boolean(process.env.CI) })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  page.setDefaultTimeout(15000)
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(() => {
    localStorage.setItem('tylina.locale', 'en')
    localStorage.setItem('tylina.getting-started.acknowledged', 'true')
  })
  const cdp = await page.context().newCDPSession(page)
  const browserCdp = await browser.newBrowserCDPSession()
  const ready = () => expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 60000 })
  const sample = async (round, fixture, stage, elapsedMs = null) => {
    const natural = await cdp.send('Runtime.getHeapUsage')
    await cdp.send('HeapProfiler.collectGarbage')
    const retained = await cdp.send('Runtime.getHeapUsage')
    const workers = await measureWorkerIsolates(browserCdp)
    samples.push({ round, fixture, stage, elapsedMs, natural, retained, workers })
  }
  const capture = async stage => {
    if (!captureHeap) return
    await mkdir(output + '.heaps', { recursive: true })
    const chunks = []
    const append = ({ chunk }) => chunks.push(chunk)
    cdp.on('HeapProfiler.addHeapSnapshotChunk', append)
    try {
      await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false })
      await writeFile(`${output}.heaps/${stage}.heapsnapshot`, chunks.join(''))
    } finally { cdp.off('HeapProfiler.addHeapSnapshotChunk', append) }
  }
  // Read only the current IndexedDB record; no snapshot remains on window or in the report.
  const persisted = (verifyResource = false) => page.evaluate(async (verifyResource) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('tylina-workspaces')
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error)
    })
    try {
      const get = (store, key) => new Promise((resolve, reject) => {
        const request = db.transaction(store).objectStore(store).get(key)
        request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error)
      })
      const session = await get('session', 'current')
      if (!session) return null
      const record = await get('workspaces', session.currentWorkspace.workspaceRootPath)
      if (!record) return null
      const workspace = record.workspace
      let resourceHash = null
      if (verifyResource) {
        const resource = Object.values(workspace.resources)[0]
        const bytes = Uint8Array.from(atob(resource.contentsBase64), char => char.charCodeAt(0))
        resourceHash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
          byte => byte.toString(16).padStart(2, '0')).join('')
      }
      return { source: workspace.files[workspace.mainFilePath]?.contents, resourceHash,
        resourceCount: Object.keys(workspace.resources).length }
    } finally { db.close() }
  }, verifyResource)
  await page.goto(base)
  await ready()
  await sample(-1, 'empty', 'startup')
  for (const fixture of fixtures) {
    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'File', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Open…', exact: true }).click()
    const selected = await chooser
    try {
      await selected.setFiles({ name: fixture.name + '.zip', mimeType: 'application/zip',
        buffer: Buffer.from(zipSync({ 'main.typ': strToU8(fixture.source), 'assets/unreferenced.bin': fixture.bytes })) })
    } finally { await selected.element().dispose() }

    await expect.poll(async () => (await persisted())?.source).toBe(fixture.source)
    await ready()
  }
  for (let round = 0; round < rounds; round++) {
    for (const fixture of fixtures) {
      const sidebar = page.getByTestId('workspace-sidebar')
      if (!await sidebar.isVisible()) await page.locator('#web-toolbar').getByRole('button', { name: 'Sidebar', exact: true }).click()
      if (!await sidebar.locator('.workspaceRecentButton').count()) await sidebar.locator('[data-sidebar-view-toggle]').click()
      const start = performance.now()
      await sidebar.locator('.workspaceRecentButton').filter({ has: page.locator('.workspaceRecentTitle', { hasText: fixture.name }) }).click()
      await expect.poll(async () => (await persisted())?.source).toBe(fixture.expected)
      await ready()
      await sample(round, fixture.name, 'opened', performance.now() - start)
      const sourceEditor = page.getByTestId('monaco-source-editor')
      if (!await sourceEditor.isVisible()) await page.getByRole('button', { name: 'Split', exact: true }).click()
      await sourceEditor.click({ position: { x: 140, y: 12 } })
      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
      await page.keyboard.insertText(` round${round}`)
      fixture.expected += ` round${round}`
      await expect.poll(async () => (await persisted())?.source).toBe(fixture.expected)
      assert.equal((await persisted()).resourceCount, 1)
      await ready()
      await sample(round, fixture.name, 'edited')
      if (round === rounds - 1) assert.equal((await persisted(true)).resourceHash, fixture.hash)
      console.log(`sample ${round}:${fixture.name}`)
    }
    if (round === 0 || round === rounds - 1) await capture(`round-${round}`)
  }
  await page.reload(); await ready()
  assert.equal((await persisted()).source, fixtures.at(-1).expected)
  assert.equal((await persisted(true)).resourceHash, fixtures.at(-1).hash)
  await sample(rounds, 'last', 'reloaded')
  await capture('reloaded')
  await page.close()
  await expect.poll(async () => (await browserCdp.send('Target.getTargets')).targetInfos
    .filter(target => target.type === 'worker').length, { timeout: 10000 }).toBe(0)
  const workersAfterPageClose = await measureWorkerIsolates(browserCdp)
  assert.deepEqual(workersAfterPageClose, [])
  assert.deepEqual(errors, [])
  const edited = samples.filter(sample => sample.stage === 'edited')
  writeBenchmarkReport(output, createBenchmarkReport({ suites: ['web-local-workspace-memory'],
    fixtureIds: fixtures.map(f => f.name), sampleCount: rounds, profile: 'production-web', startedAt,
    results: { samples, captureHeap, workersAfterPageClose, browserVersion: browser.version(),
      fixtures: fixtures.map(f => ({ name: f.name, sourceSha256: createHash('sha256').update(f.source).digest('hex'), resourceBytes: f.bytes.length, sha256: f.hash })),
      heap: createValueSummary(edited.map(s => s.retained.usedSize), 'bytes'),
      caveats: ['Real standalone app, archive import, IndexedDB, Source input, save and recent-workspace switching.',
        'Forced host GC occurs only at measurement boundaries, not during input; these are retained-heap observations, not interaction latency claims.',
        'Host heap excludes Worker heaps; Worker backing storage includes ArrayBuffers and external strings, not only WASM.',
        'DevTools may retain file-chooser nodes even after their automation handles are released; inspect retaining paths before attributing detached nodes to the app.',
        'This is a four-workspace baseline, not a leak proof or a total-process RSS budget.'] } }))
  console.log(`PASS report ${output}`)
} finally { await browser.close() }
