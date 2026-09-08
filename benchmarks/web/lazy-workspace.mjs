import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, open, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { measureWorkerIsolates } from './isolate-memory.mjs'
import { createBenchmarkReport, writeBenchmarkReport } from '../lib/report.mjs'
import { parseSampleCount, createValueSummary } from '../lib/statistics.mjs'

// Real disk fixtures and production WASM; the test transport only adapts host FS calls.
const { chromium, expect } = createRequire(new URL('../../apps/web/package.json', import.meta.url))('@playwright/test')
const base = new URL(process.env.TYLINA_WEB_BENCHMARK_URL ?? 'http://127.0.0.1:4181/')
const rounds = parseSampleCount(process.env.TYLINA_WEB_BENCHMARK_ROUNDS, { defaultValue: 5 })
const output = resolve(process.env.TYLINA_WEB_BENCHMARK_OUTPUT ?? '.benchmarks/web-lazy-workspace.json')
const source = '#include "chapters/part.typ"\n#image("assets/figure.svg", width: 20pt)\n'
const contents = { 'main.typ': source, 'chapters/part.typ': '= Lazy workspace\nRequested dependency.',
  'assets/figure.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="teal"/></svg>' }
const root = await mkdtemp(join(tmpdir(), 'tylina-lazy-memory-'))
const samples = [], reads = [], listings = [], errors = []
let browser, current = 'small', phase = 'setup'
const startedAt = Date.now()
try {
  for (const size of ['small', 'large']) {
    for (const dir of ['chapters', 'assets', 'archive', '.git']) await mkdir(join(root, size, dir), { recursive: true })
    for (const [path, text] of Object.entries(contents)) await writeFile(join(root, size, path), text)
  }
  // Sparse bytes test admission without allocating a GiB in the benchmark process.
  const large = await open(join(root, 'large', 'archive', 'unrelated.bin'), 'w')
  try { await large.truncate(1024 ** 3) } finally { await large.close() }
  for (let i = 0; i < 10000; i++) await writeFile(join(root, 'large', '.git', String(i)), '')
  browser = await chromium.launch({ headless: Boolean(process.env.CI) })
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  const cdp = await browser.newBrowserCDPSession()
  const hostCdp = await page.context().newCDPSession(page)
  page.on('pageerror', error => errors.push(error.message))
  await page.exposeFunction('readHostFile', async path => {
    assert.ok(Object.hasOwn(contents, path), `Unrelated file read: ${path}`)
    const bytes = await readFile(join(root, current, path))
    reads.push({ phase, path, bytes: bytes.length })
    return { bytes: Array.from(bytes), version: 'one' }
  })
  await page.exposeFunction('readHostDirectory', async path => {
    assert.ok(['', 'chapters', 'assets'].includes(path), `Unopened directory enumerated: ${path}`)
    listings.push({ phase, path })
    return (await readdir(join(root, current, path), { withFileTypes: true }))
      .map(entry => ({ name: entry.name, kind: entry.isDirectory() ? 'directory' : 'file', version: 'one' }))
  })
  await page.route('**/lazy-memory-host', route => route.fulfill({ contentType: 'text/html', body:
    '<!doctype html><html><body style="margin:0"><div id="editor" style="height:100vh"></div></body></html>' }))
  await page.goto(new URL('lazy-memory-host', base).href)
  for (let round = 0; round < rounds; round++) {
    for (const size of ['small', 'large']) {
      current = size; phase = `${round}:${size}`
      const start = performance.now()
      await page.evaluate(async ({ base, source, name }) => {
        const { createTylinaEditor } = await import(new URL('tylina-embed.js', base).href)
        window.editor = await createTylinaEditor(document.getElementById('editor'), {
          editorUrl: new URL('embed.html', base), locale: 'en', tools: true,
          workspace: { name, mainFile: 'main.typ', files: { 'main.typ': source } },
          fileSystem: {
            async readFile(path) { const result = await window.readHostFile(path); return { ...result, bytes: new Uint8Array(result.bytes) } },
            readDirectory: path => window.readHostDirectory(path)
          }, async onSave() {}, onError(error) { throw error }
        })
      }, { base: base.href, source, name: size })
      const frame = page.frameLocator('#editor iframe')
      await expect(frame.locator('.typst-doc')).toBeVisible({ timeout: 60000 })
      const openedMs = performance.now() - start
      await page.evaluate(() => window.editor.setMode('split'))
      await frame.getByTestId('monaco-source-editor').click({ position: { x: 140, y: 12 } })
      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
      await page.keyboard.insertText('Edited in the real workspace.')
      const result = await page.evaluate(() => window.editor.callTool('tylina', { command: 'document.validate', args: {} }))
      assert.notEqual(result.isError, true, JSON.stringify(result))
      assert.equal(result.structuredContent?.valid, true)
      const snapshot = await page.evaluate(() => window.editor.getWorkspace())
      assert.equal(snapshot.files['main.typ'], source + 'Edited in the real workspace.')
      assert.ok(Object.keys(snapshot.files).every(path => Object.hasOwn(contents, path)))
      assert.ok(Object.keys(snapshot.resources ?? {}).every(path => Object.hasOwn(contents, path)))
      const heap = await hostCdp.send('Runtime.getHeapUsage')
      const workers = await measureWorkerIsolates(cdp)
      samples.push({ round, size, openedMs, hostHeapUsedBytes: heap.usedSize,
        hostBackingStorageBytes: heap.backingStorageSize, workers,
        snapshotBytes: Buffer.byteLength(JSON.stringify(snapshot)) })
      await page.evaluate(() => { window.editor.dispose(); delete window.editor })
      await expect.poll(async () => (await cdp.send('Target.getTargets')).targetInfos.filter(t => t.type === 'worker').length).toBe(0)
      await hostCdp.send('HeapProfiler.collectGarbage')
      const disposedHeap = await hostCdp.send('Runtime.getHeapUsage')
      Object.assign(samples.at(-1), { disposedHostHeapUsedBytes: disposedHeap.usedSize,
        disposedHostBackingStorageBytes: disposedHeap.backingStorageSize })
    }
  }
  assert.deepEqual(errors, [])
  for (const sample of samples) {
    const requested = reads.filter(read => read.phase === `${sample.round}:${sample.size}`)
    for (const path of ['chapters/part.typ', 'assets/figure.svg']) assert.ok(requested.some(read => read.path === path), `Missing actual read: ${path}`)
  }
  writeBenchmarkReport(output, createBenchmarkReport({ suites: ['web-lazy-workspace'], fixtureIds: ['small', 'large'],
    sampleCount: rounds, profile: 'production-web', startedAt, results: { samples, reads, listings,
      sourceSha256: createHash('sha256').update(source).digest('hex'), browserVersion: browser.version(),
      unopenedFiles: 10001, unopenedLogicalBytes: 1024 ** 3,
      summary: Object.fromEntries(['small', 'large'].map(size => [size,
        createValueSummary(samples.filter(s => s.size === size).map(s => s.openedMs), 'ms')])),
      caveats: ['Synthetic disk fixture; sparse file logical size is not allocated disk memory.',
        'Instrumentation transport serializes requested bytes; it does not measure DSH network transport.',
        'Host heap and Worker backing storage are not process RSS or total WASM memory.',
        'Host GC runs after disposal only; paired opening order is fixed and cold samples remain in raw data.'] } }))
  console.log(`PASS ${rounds} paired rounds; no unrelated reads or recursive enumeration; ${output}`)
} finally { await browser?.close(); await rm(root, { recursive: true, force: true }) }
