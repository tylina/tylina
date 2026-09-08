// macOS filesystem-listener resource audit, independent of compiler/rendering performance.
import { createAdmittedFileWatcher } from '../../apps/desktop/src/main/workspace-persistence/admitted-file-watcher.ts'
import { mkdtemp, mkdir, writeFile, rm, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir, cpus, release } from 'node:os'
import { execFileSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'

assert.equal(process.platform, 'darwin', 'This audit measures the macOS supplemental watcher.')
const root = await realpath(await mkdtemp(join(tmpdir(), 'tylina-admitted-budget-')))
const unopened = Number(process.env.TYLINA_WATCH_UNOPENED_FILES ?? 10000)
const admitted = Number(process.env.TYLINA_WATCH_ADMITTED_FILES ?? 8)
const rounds = Number(process.env.TYLINA_WATCH_ROUNDS ?? 5)
const paths = Array.from({ length: admitted }, (_, i) => join(root, `${i}.typ`))
const descriptors = () => execFileSync('lsof', ['-p', String(process.pid), '-Ffn'], { encoding: 'utf8' })
  .split('\n').filter(line => line.startsWith(`n${root}`)).length
const samples = []
let watcher
try {
  await mkdir(join(root, '.git'))
  for (let i = 0; i < unopened; i++) await writeFile(join(root, '.git', `${i}`), '')
  for (let round = 0; round < rounds; round++) {
    for (const path of paths) await writeFile(path, '= Audit')
    const before = { rss: process.memoryUsage().rss, descriptors: descriptors() }
    const start = performance.now()
    let events = 0
    watcher = createAdmittedFileWatcher({ rootPath: root, paths, onInvalidate: () => { events++ } })
    await watcher.ready
    const readyMs = performance.now() - start
    const watching = { rss: process.memoryUsage().rss, descriptors: descriptors() }
    assert.equal(watching.descriptors, admitted)
    for (const path of paths) await rm(path)
    const deadline = performance.now() + 3000
    while (events < admitted && performance.now() < deadline) await delay(10)
    assert.ok(events >= admitted, 'Every admitted deletion must invalidate')
    watcher.close()
    watcher = undefined
    await delay(50)
    const closed = { rss: process.memoryUsage().rss, descriptors: descriptors() }
    assert.equal(closed.descriptors, 0, 'Closing after deletions must release every file descriptor')
    samples.push({ readyMs, before, watching, closed })
  }
  const sorted = samples.map(sample => sample.readyMs).sort((a, b) => a - b)
  console.log(JSON.stringify({ platform: process.platform, arch: process.arch, os: release(), node: process.version,
    cpu: cpus()[0]?.model, unopened, admitted, rounds,
    readyMs: { p50: sorted[Math.ceil(rounds * .5) - 1], p95: sorted[Math.ceil(rounds * .95) - 1] }, samples }, null, 2))
} finally { watcher?.close(); await rm(root, { recursive: true, force: true }) }
