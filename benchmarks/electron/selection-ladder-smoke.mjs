#!/usr/bin/env node
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import {
  getBenchmarkRepoRootPath,
  loadBenchmarkFixture,
  readBenchmarkCatalog
} from '../lib/catalog.mjs'
import { connectCdp } from './cdp-client.mjs'
import {
  reserveLoopbackPort,
  waitForDevtoolsTarget
} from './devtools-target.mjs'
import { focusFixtureEditTarget } from './edit-target.mjs'
import { formatElectronFailureOutput } from './failure-output.mjs'
import { installInstrumentation, waitForEditorReady } from './instrumentation.mjs'
import { launchBenchmarkElectron } from './launch-electron.mjs'
import { verifySelectionLadderInteraction } from './selection-ladder-interactions.mjs'
import { materializeElectronFixtureWorkspace } from './workspace-fixture.mjs'

const repoRootPath = getBenchmarkRepoRootPath()
const sidecarPath = process.env.TYLINA_TINYMIST_SIDECAR?.trim() || resolve(
  repoRootPath,
  'target/release',
  process.platform === 'win32' ? 'tylina-tinymist.exe' : 'tylina-tinymist'
)
if (!existsSync(sidecarPath)) {
  throw new Error(`Missing release sidecar at ${sidecarPath}`)
}

const fixture = loadBenchmarkFixture(
  readBenchmarkCatalog({ fixtureIds: ['inline-markup'] })[0]
)
if (!fixture.selectionLadder) {
  throw new Error('Inline-markup fixture is missing its selection ladder contract')
}

const temporaryRootPath = mkdtempSync(
  join(tmpdir(), 'tylina-selection-ladder-smoke-')
)
const workspacePath = join(temporaryRootPath, 'workspace')
const userDataPath = join(temporaryRootPath, 'user-data')
mkdirSync(workspacePath)
mkdirSync(userDataPath)
const mainFilePath = materializeElectronFixtureWorkspace({
  fixture,
  workspacePath
})
const remoteDebuggingPort = await reserveLoopbackPort()
const child = launchBenchmarkElectron({
  electronMode: 'preview',
  repoRootPath,
  sidecarPath,
  mainFilePath,
  userDataPath,
  remoteDebuggingPort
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
  await focusFixtureEditTarget(client, {
    markerOffset: fixture.selectionLadder.markerOffset,
    markerLength: fixture.selectionLadder.markerLength,
    workspaceRootPath: workspacePath,
    mainFilePath,
    source: fixture.source
  })
  const result = await verifySelectionLadderInteraction(client, {
    expectedRanges: fixture.selectionLadder.ranges
  })
  console.log(JSON.stringify(result, null, 2))
} catch (error) {
  throw new Error(
    `${error instanceof Error ? error.message : String(error)}\n` +
    `Electron output:\n${formatElectronFailureOutput(child.readLog())}`
  )
} finally {
  if (client) {
    await client.send('Browser.close').catch(() => undefined)
    client.close()
  }
  await child.dispose()
  const expectedPrefix = join(tmpdir(), 'tylina-selection-ladder-smoke-')
  if (!temporaryRootPath.startsWith(expectedPrefix)) {
    throw new Error(
      `Refusing to remove unexpected smoke path: ${temporaryRootPath}`
    )
  }
  rmSync(temporaryRootPath, { recursive: true, force: true })
}
