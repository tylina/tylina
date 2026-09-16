#!/usr/bin/env node

import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm
} from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'

import { getBenchmarkRepoRootPath } from '../lib/catalog.mjs'
import { connectCdp, evaluateCdp, waitForCdpValue } from './cdp-client.mjs'
import { runDocumentInteractionMatrix } from './document-interaction-matrix-interactions.mjs'
import { reserveLoopbackPort, waitForDevtoolsTarget } from './devtools-target.mjs'
import { formatElectronFailureOutput } from './failure-output.mjs'
import {
  installInstrumentation,
  requestCurrentRenderedSnapshot,
  waitForEditorReady
} from './instrumentation.mjs'
import { launchBenchmarkElectron } from './launch-electron.mjs'
import { seedElectronWorkspaceSession } from './workspace-session-fixture.mjs'

const repoRootPath = getBenchmarkRepoRootPath()
const fixturePath = resolve(
  repoRootPath,
  'tests/fixtures/performance/document-interaction-matrix.typ'
)
const fixtureSource = await readFile(fixturePath, 'utf8')
const sidecarPath = process.env.TYLINA_TINYMIST_SIDECAR?.trim() || resolve(
  repoRootPath,
  'target/release',
  process.platform === 'win32' ? 'tylina-tinymist.exe' : 'tylina-tinymist'
)
const modes = parseModes(process.env.TYLINA_DOCUMENT_MATRIX_MODES)
const targetIds = parseTargetIds(process.env.TYLINA_DOCUMENT_MATRIX_TARGETS)

if (!existsSync(sidecarPath)) {
  throw new Error(`Missing release sidecar at ${sidecarPath}`)
}

const results = []
for (const mode of modes) {
  console.log(`[document-matrix] mode=${mode}`)
  results.push(await runMode(mode))
}
if (
  results.length === 2 &&
  JSON.stringify(results[0].consistency) !== JSON.stringify(results[1].consistency)
) {
  throw new Error(
    'Document-only and Split-right produced different interaction outcomes: ' +
    JSON.stringify(results.map((result) => ({
      mode: result.mode,
      consistency: result.consistency
    })))
  )
}

const report = {
  schemaVersion: 1,
  fixture: fixturePath,
  modes: results
}
console.log(JSON.stringify(
  process.env.TYLINA_DOCUMENT_MATRIX_OUTPUT === 'summary'
    ? summarizeReport(report)
    : report,
  null,
  2
))

async function runMode(mode) {
  const temporaryRootPath = await mkdtemp(
    join(tmpdir(), `tylina-document-matrix-${mode}-`)
  )
  const workspacePath = join(temporaryRootPath, 'workspace')
  const userDataPath = join(temporaryRootPath, 'user-data')
  const mainFilePath = join(workspacePath, basename(fixturePath))
  await mkdir(workspacePath)
  await mkdir(userDataPath)
  await copyFile(fixturePath, mainFilePath)
  seedElectronWorkspaceSession({
    fixture: {
      name: 'Document interaction matrix',
      source: fixtureSource
    },
    mainFilePath,
    mode: mode === 'split-right' ? 'split' : 'document',
    userDataPath,
    workspacePath
  })

  const remoteDebuggingPort = await reserveLoopbackPort()
  const child = launchBenchmarkElectron({
    electronMode: 'preview',
    repoRootPath,
    sidecarPath,
    mainFilePath: null,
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
    await client.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false
    })
    await waitForEditorReady(client)
    await waitForRestoredMode(client, mode)
    await installInstrumentation(client)
    await requestCurrentRenderedSnapshot(client)
    return await runDocumentInteractionMatrix({
      client,
      mode,
      workspaceRootPath: workspacePath,
      mainFilePath,
      source: fixtureSource,
      targetIds
    })
  } catch (error) {
    const source = await readFile(mainFilePath, 'utf8').catch(() => null)
    const diagnostic = client
      ? await evaluateCdp(client, `(() => ({
          feedback: window.__tylinaBenchmark?.events?.at(-1)?.detail ?? null,
          errors: window.__tylinaBenchmark?.errors ?? [],
          activeElement:
            document.activeElement?.getAttribute?.('data-testid') ??
            document.activeElement?.tagName ?? null
        }))()`).catch(() => null)
      : null
    throw new Error(
      `${mode}: ${error instanceof Error ? error.message : String(error)}\n` +
      `Source: ${source}\n` +
      `Diagnostic: ${JSON.stringify(diagnostic)}\n` +
      `Electron output:\n${formatElectronFailureOutput(child.readLog())}`
    )
  } finally {
    if (client) {
      await client.send('Browser.close').catch(() => undefined)
      client.close()
    }
    await child.dispose()
    const expectedPrefix = join(tmpdir(), `tylina-document-matrix-${mode}-`)
    if (!temporaryRootPath.startsWith(expectedPrefix)) {
      throw new Error(`Refusing to remove unexpected path: ${temporaryRootPath}`)
    }
    await rm(temporaryRootPath, { recursive: true, force: true })
  }
}

async function waitForRestoredMode(client, mode) {
  const split = mode === 'split-right'
  await waitForCdpValue(client, `(() => {
    const root = document.querySelector('[data-testid="tylina-root"]')
    const splitSurface = document.querySelector('.splitSurface')
    return ${split
      ? `Boolean(
          String(root?.className).includes('mode-split') &&
          splitSurface?.querySelector('.sourcePaneShell') &&
          splitSurface?.querySelector('[data-testid="document-preview"]')
        )`
      : `Boolean(
          String(root?.className).includes('mode-document') &&
          !splitSurface
        )`}
  })()`, {
    timeoutMs: 5_000,
    description: `the restored ${mode} Document matrix surface`
  })
}

function parseModes(value) {
  if (!value?.trim()) return ['document-only', 'split-right']
  const modes = value.split(',').map((mode) => mode.trim()).filter(Boolean)
  if (
    modes.length === 0 ||
    modes.some((mode) => mode !== 'document-only' && mode !== 'split-right')
  ) {
    throw new Error(
      'Document matrix modes must be document-only and/or split-right'
    )
  }
  return [...new Set(modes)]
}

function parseTargetIds(value) {
  if (!value?.trim()) return null
  return new Set(value.split(',').map((entry) => entry.trim()).filter(Boolean))
}

function summarizeReport(report) {
  return {
    schemaVersion: report.schemaVersion,
    fixture: report.fixture,
    modes: report.modes.map((result) => ({
      mode: result.mode,
      operationCount: result.operationCount,
      structureCount: result.structureResults.length,
      partialCopy: result.partialCopy !== null,
      crossPageDrag: result.crossPageDrag !== null,
      deepNestedIme: result.deepNestedIme !== null,
      sourceLensNativeInput: result.sourceLensNativeInput !== null,
      crossPageKeyboardDirections: result.crossPageKeyboard.map(
        (entry) => entry.direction
      ),
      longPreamble: result.longPreamble !== null
    }))
  }
}
