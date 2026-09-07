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
import {
  connectCdp,
  evaluateCdp,
  waitForCdpValue
} from './cdp-client.mjs'
import { verifySoftWrapCaretOccurrence } from './caret-occurrence-interactions.mjs'
import {
  createDocumentStressFailure,
  createDocumentStressTrace,
  normalizeDocumentStressSeed
} from './document-wysiwyg-stress-model.mjs'
import {
  executeDocumentStressStep,
  installDocumentStressLedger,
  readDocumentStressDiagnostic
} from './document-wysiwyg-stress-interactions.mjs'
import {
  reserveLoopbackPort,
  waitForDevtoolsTarget
} from './devtools-target.mjs'
import { focusFixtureEditTarget } from './edit-target.mjs'
import { formatElectronFailureOutput } from './failure-output.mjs'
import {
  installInstrumentation,
  requestCurrentRenderedSnapshot,
  waitForEditorReady
} from './instrumentation.mjs'
import { launchBenchmarkElectron } from './launch-electron.mjs'

const FAILURE_PREFIX = 'TYLINA_DOCUMENT_STRESS_FAILURE '
const repoRootPath = getBenchmarkRepoRootPath()
const fixturePath = resolve(
  repoRootPath,
  'apps/desktop/tests/fixtures/performance/document-wysiwyg-stress.typ'
)
const fixtureSource = await readFile(fixturePath, 'utf8')
const bootstrapMarker = 'Stress click target'
const seed = normalizeDocumentStressSeed(
  process.env.TYLINA_DOCUMENT_STRESS_SEED
)
const fullTrace = createDocumentStressTrace(seed)
const trace = createDocumentStressTrace(seed, {
  prefixLength: process.env.TYLINA_DOCUMENT_STRESS_PREFIX
})
const modes = parseModes(process.env.TYLINA_DOCUMENT_STRESS_MODES)
const sidecarPath = process.env.TYLINA_TINYMIST_SIDECAR?.trim() || resolve(
  repoRootPath,
  'target/release',
  process.platform === 'win32' ? 'tylina-tinymist.exe' : 'tylina-tinymist'
)

if (!existsSync(sidecarPath)) {
  throw new Error(`Missing release sidecar at ${sidecarPath}`)
}
if (!existsSync(fixturePath)) {
  throw new Error(`Missing Document stress fixture at ${fixturePath}`)
}

console.log(
  `[document-stress] seed=${seed} operations=${trace.length}/${fullTrace.length} ` +
  `modes=${modes.join(',')}`
)
const results = []
for (const mode of modes) {
  results.push(await runMode(mode))
}
console.log(JSON.stringify({
  schemaVersion: 1,
  seed,
  operationCount: trace.length,
  modes: results
}, null, 2))

async function runMode(mode) {
  const temporaryRootPath = await mkdtemp(
    join(tmpdir(), `tylina-document-stress-${mode}-`)
  )
  const workspacePath = join(temporaryRootPath, 'workspace')
  const userDataPath = join(temporaryRootPath, 'user-data')
  const mainFilePath = join(workspacePath, basename(fixturePath))
  await mkdir(workspacePath)
  await mkdir(userDataPath)
  await copyFile(fixturePath, mainFilePath)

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
  const stepResults = []
  const clipboardState = { text: '' }
  let caretOccurrenceResult = null

  try {
    const target = await waitForDevtoolsTarget(remoteDebuggingPort, child)
    client = await connectCdp(target.webSocketDebuggerUrl)
    await client.send('Runtime.enable')
    await client.send('Page.enable')
    await client.send('Page.bringToFront')
    await client.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 820,
      deviceScaleFactor: 1,
      mobile: false
    })
    await waitForEditorReady(client)
    await installInstrumentation(client)
    await requestCurrentRenderedSnapshot(client)
    // Startup can briefly render the initial Draft before opening the CLI file.
    // Its successful frame must not authorize a mode change for another workspace.
    await waitForCdpValue(client, `(() => {
      const detail = window.__tylinaBenchmark.events.at(-1)?.detail
      return detail?.mainFilePath === ${JSON.stringify(mainFilePath)} &&
        detail.compileStatus === 'success' &&
        detail.previewSourceRevision === detail.sourceRevision
    })()`, { timeoutMs: 15_000, description: 'the requested stress workspace preview' })
    if (mode === 'split-right') await activateSplitRight(client)
    await installDocumentStressLedger(client)
    await bootstrapDocumentFeedback({
      client,
      workspacePath,
      mainFilePath
    })
    caretOccurrenceResult = await verifySoftWrapCaretOccurrence(client, {
      source: fixtureSource,
      marker: 'beta',
      workspaceRootPath: workspacePath,
      mainFilePath
    })
    await bootstrapDocumentFeedback({
      client,
      workspacePath,
      mainFilePath
    })

    for (const step of trace) {
      console.log(
        `[document-stress:${mode}] ${step.index + 1}/${trace.length} ${step.id}`
      )
      try {
        stepResults.push(await executeDocumentStressStep({
          client,
          step,
          mode,
          workspaceRootPath: workspacePath,
          mainFilePath,
          clipboardState
        }))
      } catch (error) {
        const source = await readFile(mainFilePath, 'utf8').catch(
          () => '<source unavailable>'
        )
        const state = await readDocumentStressDiagnostic(client).catch(
          (diagnosticError) => ({
            diagnosticError: diagnosticError instanceof Error
              ? diagnosticError.message
              : String(diagnosticError)
          })
        )
        const failure = createDocumentStressFailure({
          seed,
          mode,
          trace,
          stepIndex: step.index,
          error,
          source,
          state,
          electronOutput: formatElectronFailureOutput(child.readLog())
        })
        const stressError = new Error(
          `Document stress failed at ${mode} step ${step.index} (${step.id}); ` +
          `replay with TYLINA_DOCUMENT_STRESS_SEED=${seed} ` +
          `TYLINA_DOCUMENT_STRESS_PREFIX=${step.index + 1} ` +
          `TYLINA_DOCUMENT_STRESS_MODES=${mode}`
        )
        stressError.documentStressFailure = failure
        throw stressError
      }
    }

    const finalSource = await readFile(mainFilePath, 'utf8')
    const diagnostic = await readDocumentStressDiagnostic(client)
    if (diagnostic.revisionOrderViolation || diagnostic.errors.length > 0) {
      throw new Error(
        `Document stress ended with an invalid ledger: ${JSON.stringify(diagnostic)}`
      )
    }
    return {
      mode,
      operations: stepResults,
      caretOccurrence: caretOccurrenceResult,
      finalSourceBytes: Buffer.byteLength(finalSource, 'utf8'),
      finalRevision: diagnostic.latest?.sourceRevision ?? null,
      renderedEvents: diagnostic.eventCount
    }
  } catch (error) {
    if (error?.documentStressFailure) {
      console.error(
        `${FAILURE_PREFIX}${JSON.stringify(error.documentStressFailure, null, 2)}`
      )
      throw error
    }
    const output = formatElectronFailureOutput(child.readLog())
    const rendererFailure = client ? await evaluateCdp(client,
      `document.querySelector('.rootErrorRecovery details')?.textContent ?? ''`
    ).catch(() => '') : ''
    throw new Error(
      `${error instanceof Error ? error.message : String(error)}\n` +
      (rendererFailure ? `Renderer failure: ${rendererFailure}\n` : '') +
      `Electron output:\n${output}`
    )
  } finally {
    if (client) {
      await client.send('Browser.close').catch(() => undefined)
      client.close()
    }
    await child.dispose()
    await removeTemporaryRoot(temporaryRootPath, mode)
  }
}

async function activateSplitRight(client) {
  await waitForCdpValue(client,
    `document.querySelector('.modeButton') instanceof HTMLButtonElement`,
    { timeoutMs: 5_000, description: 'the Document/Split mode control' })
  await evaluateCdp(client, `(() => {
    const button = document.querySelector('.modeButton')
    if (!(button instanceof HTMLButtonElement)) {
      throw new Error('Missing Document/Split mode button')
    }
    button.click()
    return true
  })()`)
  await waitForCdpValue(
    client,
    `(() => {
      const root = document.querySelector('[data-testid="tylina-root"]')
      const split = document.querySelector('.splitSurface')
      return Boolean(
        String(root?.className).includes('mode-split') &&
        split?.querySelector('.sourcePaneShell') &&
        split?.querySelector('[data-testid="document-preview"]')
      )
    })()`,
    { timeoutMs: 5_000, description: 'the Split-right Document surface' }
  )
}

async function bootstrapDocumentFeedback({
  client,
  workspacePath,
  mainFilePath
}) {
  const markerOffset = uniqueMarkerOffset(fixtureSource, bootstrapMarker)
  await focusFixtureEditTarget(client, {
    markerOffset,
    markerLength: bootstrapMarker.length,
    workspaceRootPath: workspacePath,
    mainFilePath,
    source: fixtureSource
  })
  await waitForCdpValue(
    client,
    `(() => {
      const state = window.__tylinaDocumentStress
      const latest = state?.events.at(-1)
      return Boolean(
        latest?.compileStatus === 'success' &&
        latest.previewSourceRevision === latest.sourceRevision +
          (latest.compileInputVariant === 'canonical' ? 0 : 1) &&
        (
          document.querySelector('[data-testid="source-caret"]') ||
          document.querySelector('[data-testid="source-selection-box"]')
        )
      )
    })()`,
    { timeoutMs: 5_000, description: 'the initial Document stress feedback' }
  )
}

async function removeTemporaryRoot(temporaryRootPath, mode) {
  const expectedPrefix = join(tmpdir(), `tylina-document-stress-${mode}-`)
  if (!temporaryRootPath.startsWith(expectedPrefix)) {
    throw new Error(
      `Refusing to remove unexpected stress path: ${temporaryRootPath}`
    )
  }
  await rm(temporaryRootPath, { recursive: true, force: true })
}

function parseModes(value) {
  if (!value?.trim()) return ['document-only', 'split-right']
  const modes = value.split(',').map((mode) => mode.trim()).filter(Boolean)
  if (
    modes.length === 0 ||
    modes.some((mode) => mode !== 'document-only' && mode !== 'split-right')
  ) {
    throw new Error(
      'Document stress modes must be document-only and/or split-right'
    )
  }
  return [...new Set(modes)]
}

function uniqueMarkerOffset(source, marker) {
  const first = source.indexOf(marker)
  const second = source.indexOf(marker, first + 1)
  if (first < 0 || second >= 0) {
    throw new Error(`Bootstrap marker must occur exactly once: ${marker}`)
  }
  return first
}
