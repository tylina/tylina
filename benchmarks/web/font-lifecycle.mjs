import assert from 'node:assert/strict'
import { measureWorkerIsolates } from './isolate-memory.mjs'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { createBenchmarkReport, writeBenchmarkReport } from '../lib/report.mjs'
import { createValueSummary, parseSampleCount } from '../lib/statistics.mjs'

// A dedicated browser owns every PID measured here; no user's browser is inspected.
if (!['darwin', 'linux'].includes(process.platform)) throw new Error('RSS sampling currently supports macOS and Linux')
const require = createRequire(new URL('../../apps/web/package.json', import.meta.url))
const { chromium, expect } = require('@playwright/test')
const base = new URL(process.env.TYLINA_WEB_BENCHMARK_URL ?? 'http://127.0.0.1:4181/')
const rounds = parseSampleCount(process.env.TYLINA_WEB_BENCHMARK_ROUNDS, { defaultValue: 5 })
const output = resolve(process.env.TYLINA_WEB_BENCHMARK_OUTPUT ?? '.benchmarks/web-font-lifecycle.json')
const fixtures = [
  { id: 'latin', source: '#set text(font: "Libertinus Serif")\nLatin document.' },
  { id: 'cjk', source: '#set text(font: "Noto Sans CJK SC")\n中文文档，日本語，한국어。' },
  { id: 'math-plex', source: '#set text(font: "IBM Plex Serif")\nA mathematical document. $integral_0^1 x^2 dif x = 1/3$' }
]
const samples = [], fontRequests = [], errors = []
const startedAt = Date.now()
const browser = await chromium.launch({ headless: Boolean(process.env.CI) })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const page = await context.newPage()
  page.on('pageerror', error => errors.push(error.message))
  let phase = 'startup'
  page.on('request', request => {
    const name = new URL(request.url()).pathname.split('/').at(-1)
    if (['.otf', '.ttf', '.ttc'].some(suffix => name.endsWith(suffix))) fontRequests.push({ phase, name })
  })
  const browserCdp = await browser.newBrowserCDPSession()
  const pageCdp = await context.newCDPSession(page)
  const sample = async (round, fixture, stage, elapsedMs = null) => {
    const { processInfo } = await browserCdp.send('SystemInfo.getProcessInfo')
    const sampledAtMs = performance.now()
    const pids = processInfo.map(process => process.id)
    const rows = execFileSync('ps', ['-o', 'pid=,rss=', '-p', pids.join(',')], { encoding: 'utf8' })
    const rss = new Map(rows.trim().split('\n').map(line => line.trim().split(/\s+/u).map(Number)))
    const rssBytesByRole = {}
    for (const process of processInfo) {
      if (!rss.has(process.id)) continue // A retired renderer can exit between CDP and ps.
      rssBytesByRole[process.type] = (rssBytesByRole[process.type] ?? 0) + rss.get(process.id) * 1024
    }
    const workerIsolates = await measureWorkerIsolates(browserCdp)
    const workers = workerIsolates.length
    const heap = await pageCdp.send('Runtime.getHeapUsage')
    samples.push({ round, fixture, stage, elapsedMs, workers, rssBytesByRole, sampledAtMs,
      processCpuSeconds: processInfo.map(({ id, type, cpuTime }) => ({ pid: id, role: type, seconds: cpuTime })),
      totalRssBytes: Object.values(rssBytesByRole).reduce((sum, value) => sum + value, 0),
      // This target's heap excludes dedicated Worker heaps and is not total WASM memory.
      hostTargetHeapUsedBytes: heap.usedSize, hostBackingStorageBytes: heap.backingStorageSize,
      workerIsolates })
    return workers
  }
  await page.route('**/font-lifecycle-host', route => route.fulfill({ contentType: 'text/html', body:
    '<!doctype html><html><body style="margin:0"><div id="editor" style="height:100vh"></div></body></html>' }))
  await page.goto(new URL('font-lifecycle-host', base).href)
  const beforeWorkers = await sample(-1, 'none', 'before')
  for (let round = 0; round < rounds; round++) {
    for (const [index, fixture] of fixtures.entries()) {
      phase = `${round}:${fixture.id}`
      const start = performance.now()
      await page.evaluate(async ({ base, fixture, round, index }) => {
        const workspace = { id: `${round}-${fixture.id}`, name: fixture.id, mainFile: 'main.typ', files: { 'main.typ': fixture.source } }
        if (index === 0) {
          const { createTylinaEditor } = await import(new URL('tylina-embed.js', base).href)
          window.fontEditor = await createTylinaEditor(document.getElementById('editor'), {
            editorUrl: new URL('embed.html', base), locale: 'en', tools: true, workspace, async onSave() {},
            onError(error) { throw error }
          })
        } else await window.fontEditor.loadWorkspace(workspace)
      }, { base: base.href, fixture, round, index })
      const frame = page.frameLocator('#editor iframe')
      await expect(frame.locator('.typst-doc')).toBeVisible({ timeout: 60_000 })
      await sample(round, fixture.id, 'opened', performance.now() - start)
      await page.evaluate(() => window.fontEditor.setMode('split'))
      const source = frame.getByTestId('monaco-source-editor')
      await source.click({ position: { x: 140, y: 12 } })
      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
      for (let edit = 0; edit < 3; edit++) await page.keyboard.insertText(` edit${edit}`)
      const expected = fixture.source + ' edit0 edit1 edit2'
      await expect.poll(() => page.evaluate(async () => (await window.fontEditor.getWorkspace()).files['main.typ'])).toBe(expected)
      const validation = await page.evaluate(() => window.fontEditor.callTool('tylina', { command: 'document.validate', args: {} }))
      assert.notEqual(validation.isError, true)
      assert.equal(validation.structuredContent?.valid, true, 'edits must compile through the real document tool')
      await sample(round, fixture.id, 'edited')
      if (round === rounds - 1 && index === fixtures.length - 1) await page.screenshot({ path: output + '.png' })
    }
    await page.evaluate(() => { window.fontEditor.dispose(); delete window.fontEditor })
    await expect(page.locator('#editor iframe')).toHaveCount(0)
    await expect.poll(async () => (await browserCdp.send('Target.getTargets')).targetInfos.filter(target => target.type === 'worker').length).toBe(beforeWorkers)
    await pageCdp.send('HeapProfiler.collectGarbage')
    await sample(round, 'none', 'disposed')
  }
  assert.deepEqual(errors, [])
  assert.ok(fontRequests.length > 0, 'the fresh browser must exercise actual font downloads')
  assert.ok(fontRequests.every(request => request.phase.startsWith('0:')), 'later editor lifetimes must reuse cached fonts')
  const groups = [...new Set(samples.filter(s => s.round >= 0).map(s => `${s.fixture}:${s.stage}`))]
  const summary = Object.fromEntries(groups.map(group => {
    const entries = samples.filter(s => `${s.fixture}:${s.stage}` === group)
    return [group, { rss: createValueSummary(entries.map(s => s.totalRssBytes), 'bytes'),
      workers: createValueSummary(entries.map(s => s.workers), 'count') }]
  }))
  const report = createBenchmarkReport({ suites: ['web-font-lifecycle'], fixtureIds: fixtures.map(f => f.id),
    sampleCount: rounds, profile: 'production-web', startedAt,
    results: { samples, summary, fontRequests, browserVersion: browser.version(),
      fixtures: fixtures.map(f => ({ id: f.id, sha256: createHash('sha256').update(f.source).digest('hex') })),
      caveats: ['RSS is resident process memory, not retained JavaScript heap or an allocation-leak proof.',
        'Summed RSS can count shared pages more than once; compare process roles and the empty-host baseline.',
        'Worker isolate heap and ArrayBuffer/external-string backing storage are measured separately; neither is total WASM memory.',
        'Font request events are logical requests, not measured wire bytes.',
        'Opened timings combine initialization and preview; cold and warm samples remain separate in raw data.',
        'CPU counters are cumulative seconds per Chromium PID, not instantaneous percentages; retired processes cannot be differenced.',
        'No forced GC while editing; host-target GC is requested only after iframe disposal.'] } })
  writeBenchmarkReport(output, report)
  console.log(`PASS ${rounds} rounds, ${rounds * fixtures.length * 3} edits; report ${output}`)
} finally { await browser.close() }
