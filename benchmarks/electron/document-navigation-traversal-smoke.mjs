#!/usr/bin/env node

import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import {
  getBenchmarkRepoRootPath,
  loadBenchmarkFixture,
  readBenchmarkCatalog
} from '../lib/catalog.mjs'
import { connectCdp, evaluateCdp, waitForCdpValue } from './cdp-client.mjs'
import { runDocumentNavigationTraversals } from './document-navigation-traversal-interactions.mjs'
import { readDocumentInteractionFeedback } from './document-interaction-feedback.mjs'
import { reserveLoopbackPort, waitForDevtoolsTarget } from './devtools-target.mjs'
import { formatElectronFailureOutput } from './failure-output.mjs'
import {
  installInstrumentation,
  requestCurrentRenderedSnapshot,
  waitForEditorReady
} from './instrumentation.mjs'
import { launchBenchmarkElectron } from './launch-electron.mjs'
import { materializeElectronFixtureWorkspace } from './workspace-fixture.mjs'
import { seedElectronWorkspaceSession } from './workspace-session-fixture.mjs'

const repoRootPath = getBenchmarkRepoRootPath()
const sidecarPath = process.env.TYLINA_TINYMIST_SIDECAR?.trim() || resolve(
  repoRootPath,
  'target/release',
  process.platform === 'win32' ? 'tylina-tinymist.exe' : 'tylina-tinymist'
)
const fixturePath = process.env.TYLINA_BENCH_FIXTURE?.trim()
const endMarker = process.env.TYLINA_BENCH_END_MARKER?.trim()
const phases = parsePhases(process.env.TYLINA_DOCUMENT_TRAVERSAL_PHASES)
const mode = parseMode(process.env.TYLINA_DOCUMENT_TRAVERSAL_MODE)

if (!existsSync(sidecarPath)) {
  throw new Error(`Missing release sidecar at ${sidecarPath}`)
}
if (!fixturePath || !endMarker) {
  throw new Error(
    'Document traversal requires TYLINA_BENCH_FIXTURE and ' +
    'TYLINA_BENCH_END_MARKER'
  )
}

const fixtureDefinition = readBenchmarkCatalog({
  externalFixturePath: fixturePath,
  externalFixtureName: process.env.TYLINA_BENCH_FIXTURE_NAME,
  externalEditMarker: process.env.TYLINA_BENCH_EDIT_MARKER,
  externalWorkspaceRoot: process.env.TYLINA_BENCH_WORKSPACE_ROOT,
  externalProjectRoot: process.env.TYLINA_BENCH_PROJECT_ROOT
})[0]
const fixture = loadBenchmarkFixture(fixtureDefinition)
const temporaryRootPath = mkdtempSync(
  join(tmpdir(), `tylina-document-traversal-${mode}-`)
)
const workspacePath = join(temporaryRootPath, 'workspace')
const userDataPath = join(temporaryRootPath, 'user-data')
mkdirSync(workspacePath)
mkdirSync(userDataPath)
const mainFilePath = materializeElectronFixtureWorkspace({ fixture, workspacePath })
seedElectronWorkspaceSession({
  fixture,
  mainFilePath,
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
  if (mode === 'split-right') await activateSplitRight(client)
  await installInstrumentation(client)
  await requestCurrentRenderedSnapshot(client)
  const results = await runDocumentNavigationTraversals({
    client,
    workspaceRootPath: workspacePath,
    mainFilePath,
    source: fixture.source,
    startMarker: fixture.editMarker,
    endMarker,
    phases
  })
  console.log(JSON.stringify({
    schemaVersion: 1,
    fixture: {
      name: fixture.name,
      sourceBytes: fixture.sourceBytes
    },
    mode,
    phases: results
  }, null, 2))
} catch (error) {
  const source = readFileSync(mainFilePath, 'utf8')
  const diagnostic = client
    ? {
        feedback: await readDocumentInteractionFeedback(client).catch(() => null),
      renderer: await evaluateCdp(client, `(() => ({
          latest: (() => {
            const detail = window.__tylinaBenchmark?.events?.at(-1)?.detail
            return detail ? {
              sourceRevision: detail.sourceRevision,
              previewSourceRevision: detail.previewSourceRevision,
              renderGeneration: detail.renderGeneration,
              previewRenderGeneration: detail.previewRenderGeneration,
              compileInputVariant: detail.compileInputVariant,
              compileStatus: detail.compileStatus,
              selectedRange: detail.selectedSourceRange
                ? [
                    detail.selectedSourceRange.start.offset,
                    detail.selectedSourceRange.end.offset
                  ]
                : null,
              renderedPositions: detail.selectedRenderedPositions.length,
              renderedSelectionBoxes:
                detail.selectedRenderedSelectionBoxes.length,
              documentTargetKind: detail.documentTargetKind,
              documentTargetAnchorBoxes: detail.documentTargetAnchorBoxes.length,
              activeEditingSurface: detail.activeEditingSurface
            } : null
          })(),
          recentEvents: (window.__tylinaBenchmark?.events ?? []).slice(-32).map(
            ({ detail }, index, events) => ({
              relativeIndex: index - events.length,
              sourceRevision: detail.sourceRevision,
              previewSourceRevision: detail.previewSourceRevision,
              renderGeneration: detail.renderGeneration,
              previewRenderGeneration: detail.previewRenderGeneration,
              compileInputVariant: detail.compileInputVariant,
              compileStatus: detail.compileStatus,
              selectedRange: detail.selectedSourceRange
                ? [
                    detail.selectedSourceRange.start.offset,
                    detail.selectedSourceRange.end.offset
                  ]
                : null,
              renderedPositions: detail.selectedRenderedPositions.length,
              renderedSelectionBoxes:
                detail.selectedRenderedSelectionBoxes.length,
              documentTargetKind: detail.documentTargetKind,
              documentTargetAnchorBoxes: detail.documentTargetAnchorBoxes.length,
              activeEditingSurface: detail.activeEditingSurface
            })
          ),
          errors: window.__tylinaBenchmark?.errors ?? [],
          active:
            document.activeElement?.getAttribute?.('data-testid') ??
            document.activeElement?.tagName ?? null,
          previewScrollTop:
            document.querySelector('[data-testid="document-preview"]')?.scrollTop ?? null
        }))()`).catch(() => null)
      }
    : null
  throw new Error(
    `${error instanceof Error ? error.message : String(error)}\n` +
    `Diagnostic: ${JSON.stringify(diagnostic)}\n` +
    `Source: ${source}\n` +
    `Electron output:\n${formatElectronFailureOutput(child.readLog())}`
  )
} finally {
  if (client) {
    await client.send('Browser.close').catch(() => undefined)
    client.close()
  }
  await child.dispose()
  const expectedPrefix = join(tmpdir(), `tylina-document-traversal-${mode}-`)
  if (!temporaryRootPath.startsWith(expectedPrefix)) {
    throw new Error(`Refusing to remove unexpected path: ${temporaryRootPath}`)
  }
  rmSync(temporaryRootPath, { recursive: true, force: true })
}

async function activateSplitRight(client) {
  await evaluateCdp(client, `(() => {
    const button = document.querySelector('.modeButton')
    if (!(button instanceof HTMLButtonElement)) {
      throw new Error('Missing Document/Split mode button')
    }
    button.click()
    return true
  })()`)
  await waitForCdpValue(client, `(() => {
    const root = document.querySelector('[data-testid="tylina-root"]')
    return String(root?.className).includes('mode-split') &&
      document.querySelector('.splitSurface .sourcePaneShell')
      ? true
      : null
  })()`, {
    timeoutMs: 5_000,
    description: 'the Split-right traversal surface'
  })
}

function parsePhases(value) {
  const phases = value?.trim()
    ? value.split(',').map((entry) => entry.trim()).filter(Boolean)
    : ['down', 'up', 'right', 'left']
  const allowed = new Set(['left', 'up', 'right', 'down', 'backspace'])
  if (phases.length === 0 || phases.some((phase) => !allowed.has(phase))) {
    throw new Error(
      'Traversal phases must be left, up, right, down, and/or backspace'
    )
  }
  return [...new Set(phases)]
}

function parseMode(value) {
  const mode = value?.trim() || 'document-only'
  if (mode !== 'document-only' && mode !== 'split-right') {
    throw new Error('Traversal mode must be document-only or split-right')
  }
  return mode
}
