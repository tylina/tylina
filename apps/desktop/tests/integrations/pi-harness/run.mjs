import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { spawnSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'
import { chromium, expect } from '@playwright/test'
import { serveModel } from './http-fixture.mjs'

const root = fileURLToPath(new URL('../../../../../', import.meta.url))
const source = dirname(fileURLToPath(import.meta.url))
const output = join(root, '.benchmarks/pi-harness-probe')
const dependencies = join(root, '.benchmarks/pi-harness-deps')
const modules = join(dependencies, 'node_modules')
await mkdir(output, { recursive: true })
if (process.argv.includes('--install')) {
  const result = spawnSync('npm', ['install', '--prefix', dependencies, '--ignore-scripts', '--no-audit', '--no-fund',
    '--package-lock=false', '--save-exact', '@earendil-works/pi-agent-core@0.85.1', '@earendil-works/pi-ai@0.85.1',
    'pathe@2.0.3', 'esbuild@0.25.12'], { stdio: 'inherit' })
  if (result.status !== 0) process.exit(result.status ?? 1)
}
for (const name of ['pi-agent-core', 'pi-ai']) {
  const pkg = JSON.parse(await readFile(join(modules, '@earendil-works', name, 'package.json')))
  assert.equal(pkg.version, '0.85.1', 'Run this probe with --install to prepare its isolated pinned dependencies')
}
const { build } = await import(pathToFileURL(join(modules, 'esbuild/lib/main.js')).href)
await build({ entryPoints: [join(source, 'probe.mjs')], bundle: true, platform: 'browser', format: 'esm',
  target: 'es2022', outfile: join(output, 'probe.js'), nodePaths: [modules], minify: true })
const script = await readFile(join(output, 'probe.js'))
const appRoot = join(root, 'apps/web/dist')
const types = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json' }
const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://localhost')
    if (url.pathname === '/model/chat/completions') { await serveModel(request, response); return }
    if (url.pathname === '/model-failure/chat/completions') { await serveModel(request, response, true); return }
    if (url.pathname === '/') {
      response.setHeader('content-type', 'text/html')
      response.end('<!doctype html><title>Pi browser acceptance</title><p id="status">Pi browser harness</p><div id="editor" style="height:700px"></div>')
    } else if (url.pathname === '/probe.js') {
      response.setHeader('content-type', 'text/javascript'); response.end(script)
    } else {
      assert.ok(url.pathname.startsWith('/app/'))
      const path = resolve(appRoot, decodeURIComponent(url.pathname.slice('/app/'.length)))
      const within = relative(appRoot, path)
      assert.ok(!isAbsolute(within) && within !== '..' && !within.startsWith(`..${sep}`))
      response.setHeader('content-type', types[extname(path)] ?? 'application/octet-stream')
      response.end(await readFile(path))
    }
  } catch { response.writeHead(404); response.end('Not found') }
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const browser = await chromium.launch({ headless: Boolean(process.env.CI) })
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 850 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(`http://127.0.0.1:${server.address().port}`)
  const fresh = await page.evaluate(async () => (await import('/probe.js')).probe())
  assert.equal(fresh.toolCount, 18)
  assert.equal(fresh.modelCalls, 5)
  assert.equal(fresh.toolCalls, 4)
  assert.equal(fresh.rendered, true)
  assert.equal(fresh.validation.valid, true)
  await page.reload()
  const restored = await page.evaluate(async () => (await import('/probe.js')).probe(true))
  assert.equal(restored.name, 'Browser session')
  assert.equal(restored.effort, 'max')
  assert.deepEqual(restored.entries, fresh.entries)
  assert.equal(restored.source, fresh.source)
  assert.equal(restored.modelCalls, 0)
  assert.equal(restored.toolCalls, 0)
  assert.equal(restored.appends, 0)
  assert.deepEqual(restored.open, [])
  const failedCheckpoint = await page.evaluate(async () => (await import('/probe.js')).verifyFailedCheckpoint())
  assert.match(failedCheckpoint.failure, /write|fault|commit/i)
  assert.equal(failedCheckpoint.modelCalls, 0)
  assert.deepEqual(errors, [])
  const origin = new URL(page.url()).origin
  const crashContext = await browser.newContext()
  const writing = await crashContext.newPage()
  await writing.goto(origin)
  await writing.evaluate(async () => (await import('/probe.js')).openCrashProbe())
  await expect.poll(async () => {
    const value = await writing.evaluate(async () => (await import('/probe.js')).inspectCrashProbe())
    if (value.failure) throw new Error(value.failure)
    return value.ready
  }, { timeout: 30_000 }).toBe(true)
  const beforeCrash = await writing.evaluate(async () => (await import('/probe.js')).inspectCrashProbe())
  // Crash immediately after the host acknowledges durability, without waiting for
  // the editor's asynchronous external-change projection or another compile.
  assert.equal(beforeCrash.savedSource, beforeCrash.expected)
  assert.equal(beforeCrash.toolCalls, 2)
  assert.equal(beforeCrash.entries.filter((entry) => entry.type === 'message' &&
    entry.message.role === 'toolResult' && entry.message.toolName === 'tylina_write_file').length, 0)
  await writing.close()
  const recovering = await crashContext.newPage()
  await recovering.goto(origin)
  const interrupted = await recovering.evaluate(async () => (await import('/probe.js')).openCrashProbe(true))
  assert.equal(interrupted.open.length, 1)
  assert.equal(interrupted.source, beforeCrash.savedSource)
  assert.equal(interrupted.modelCalls, 0)
  assert.equal(interrupted.toolCalls, 0)
  assert.equal(interrupted.appends, 0, 'opening an interrupted Pi session is read-only')
  const continued = await recovering.evaluate(async () => (await import('/probe.js')).continueCrashProbe())
  assert.equal(continued.result.kind, 'settled')
  assert.equal(continued.result.outcome.status, 'completed')
  assert.equal(continued.source, beforeCrash.savedSource)
  assert.equal(continued.modelCalls, 1)
  assert.equal(continued.toolCalls, 0, 'explicit continuation must not replay the unacknowledged write')
  const receipt = continued.entries.filter((entry) => entry.type === 'message' &&
    entry.message.role === 'toolResult' && entry.message.toolName === 'tylina_write_file')
  assert.equal(receipt.length, 1)
  assert.equal(receipt[0].message.isError, true)
  assert.match(JSON.stringify(receipt[0].message.content), /interrupt/i)
  await recovering.evaluate(async () => (await import('/probe.js')).closeCrashProbe())
  await recovering.reload()
  const reopened = await recovering.evaluate(async () => (await import('/probe.js')).openCrashProbe(true))
  assert.deepEqual(reopened.open, [])
  assert.deepEqual(reopened.entries, continued.entries)
  assert.equal(reopened.source, beforeCrash.savedSource)
  assert.equal(reopened.modelCalls + reopened.toolCalls + reopened.appends, 0)
  await recovering.evaluate(async () => (await import('/probe.js')).closeCrashProbe())
  await crashContext.close()
  await page.reload()
  const runtime = await page.evaluate(async () => (await import('/probe.js')).probeRuntime())
  assert.equal(runtime.modelCalls, 5)
  assert.equal(runtime.toolCalls, 4)
  assert.equal(runtime.validations, 1)
  assert.equal(runtime.completed, 4)
  assert.ok(runtime.chunkWrites > 0)
  await page.reload()
  const runtimeRestored = await page.evaluate(async () => (await import('/probe.js')).probeRuntime(true))
  assert.equal(runtimeRestored.source, runtime.source)
  assert.deepEqual(runtimeRestored.entries, runtime.entries)
  assert.equal(runtimeRestored.name, 'Product Pi runtime')
  assert.equal(runtimeRestored.effort, 'max')
  assert.equal(runtimeRestored.chunkWrites + runtimeRestored.modelCalls + runtimeRestored.toolCalls + runtimeRestored.validations, 0)
  await page.reload()
  const cancelled = await page.evaluate(async () => (await import('/probe.js')).probeRuntime(false, 'cancel'))
  assert.equal(cancelled.cancelled, true)
  assert.equal(cancelled.outcome, 'aborted')
  assert.equal(cancelled.toolCalls, 2)
  assert.equal(cancelled.validations, 0)
  await page.reload()
  const afterCancellation = await page.evaluate(async () => (await import('/probe.js')).probeRuntime(true, 'continue'))
  assert.equal(afterCancellation.source, runtime.source)
  assert.equal(afterCancellation.source, cancelled.source)
  assert.equal(afterCancellation.outcome, 'completed')
  assert.equal(afterCancellation.toolCalls, 2, 'only validation and rendering run after cancellation; the write is not replayed')
  await page.reload()
  const failed = await page.evaluate(async () => (await import('/probe.js')).probeRuntime(false, 'failure'))
  assert.equal(failed.failureStatus, 503)
  assert.equal(failed.outcome, 'failed')
  assert.equal(failed.toolCalls, 2)
  await page.reload()
  const afterFailure = await page.evaluate(async () => (await import('/probe.js')).probeRuntime(true, 'continue'))
  assert.equal(afterFailure.source, failed.source)
  assert.equal(afterFailure.outcome, 'completed')
  assert.equal(afterFailure.toolCalls, 2)
  const report = { version: '0.85.1', bytes: script.length, gzipBytes: gzipSync(script).length,
    fresh: { ...fresh, entries: fresh.entries.length }, restored: { ...restored, entries: restored.entries.length }, failedCheckpoint,
    crashRecovery: { sourcePreserved: true, replayedTools: continued.toolCalls, interruptedReceipt: receipt[0].message },
    runtime: { ...runtime, entries: runtime.entries.length }, runtimeRestored: { ...runtimeRestored, entries: runtimeRestored.entries.length },
    cancellation: { outcome: cancelled.outcome, sourcePreserved: true, resumedTools: afterCancellation.toolCalls },
    modelFailure: { status: failed.failureStatus, sourcePreserved: true, resumedTools: afterFailure.toolCalls } }
  await writeFile(join(output, 'result.json'), JSON.stringify(report, null, 2) + '\n')
  console.log(JSON.stringify(report, null, 2))
} finally { await browser.close(); await new Promise((resolve) => server.close(resolve)) }
