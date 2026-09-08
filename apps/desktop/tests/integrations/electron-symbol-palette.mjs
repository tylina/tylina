import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launchBenchmarkElectron } from '../../../../benchmarks/electron/launch-electron.mjs'
import { reserveLoopbackPort, waitForDevtoolsTarget } from '../../../../benchmarks/electron/devtools-target.mjs'
import { connectCdp, evaluateCdp } from '../../../../benchmarks/electron/cdp-client.mjs'
import { waitForEditorReady, installInstrumentation } from '../../../../benchmarks/electron/instrumentation.mjs'
import { measureSymbolPalettePerformance } from '../../../../benchmarks/electron/symbol-palette-performance.mjs'
import { getBenchmarkRepoRootPath } from '../../../../benchmarks/lib/catalog.mjs'

const repoRootPath = getBenchmarkRepoRootPath()
const evidenceDirectory = join(repoRootPath, '.benchmarks/symbol-palette')
await mkdir(evidenceDirectory, { recursive: true })
for (let round = 0; round < 5; round++) {
  const userDataPath = await mkdtemp(join(tmpdir(), 'tylina-symbol-palette-'))
  const remoteDebuggingPort = await reserveLoopbackPort()
  const child = launchBenchmarkElectron({
    electronMode: 'preview', repoRootPath, userDataPath, remoteDebuggingPort,
    sidecarPath: process.env.TYLINA_TINYMIST_SIDECAR?.trim() || resolve(
      repoRootPath, 'target/release', process.platform === 'win32' ? 'tylina-tinymist.exe' : 'tylina-tinymist'
    )
  })
  let client
  try {
    const target = await waitForDevtoolsTarget(remoteDebuggingPort, child)
    client = await connectCdp(target.webSocketDebuggerUrl)
    await client.send('Runtime.enable')
    await client.send('Page.enable')
    await client.send('Page.bringToFront')
    await waitForEditorReady(client)
    await installInstrumentation(client)
    const result = await measureSymbolPalettePerformance({ client, sampleCount: 10 })
    await writeFile(join(evidenceDirectory, `round-${round}.json`), JSON.stringify(result, null, 2))
    console.log(`Round ${round + 1}: empty Draft restored and ${result.insertions.length} symbols inserted`)
  } catch (error) {
    const state = client ? await evaluateCdp(client, `({
      events: window.__tylinaBenchmark?.events.slice(-40),
      hint: Boolean(document.querySelector('[data-testid="source-whitespace-hint"]'))
    })`).catch(() => null) : null
    await writeFile(join(evidenceDirectory, `failure-${round}.json`),
      JSON.stringify({ round, error: String(error), state, log: child.readLog() }, null, 2))
    throw error
  } finally {
    if (client) {
      await client.send('Browser.close').catch(() => undefined)
      client.close()
    }
    await child.dispose()
    await rm(userDataPath, { recursive: true, force: true })
  }
}
