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
import {
  createDurationSummary,
  parseSampleCount
} from '../lib/statistics.mjs'
import {
  connectCdp,
  evaluateCdp,
  waitForCdpValue
} from './cdp-client.mjs'
import { formatElectronFailureOutput } from './failure-output.mjs'
import {
  installInstrumentation,
  requestCurrentRenderedSnapshot,
  waitForEditorReady
} from './instrumentation.mjs'
import { launchBenchmarkElectron } from './launch-electron.mjs'
import { drainSidecarPerformanceSamples } from './metrics.mjs'
import {
  readDocumentInteractionFeedback,
  waitForDocumentInteractionFeedback
} from './document-interaction-feedback.mjs'
import {
  focusPrecomputedDocumentPoint,
  precomputeFixtureDocumentPoint
} from './precomputed-document-point.mjs'
import { reserveLoopbackPort, waitForDevtoolsTarget } from './devtools-target.mjs'
import { dispatchKey } from './source-interactions.mjs'
import { materializeElectronFixtureWorkspace } from './workspace-fixture.mjs'
import { seedElectronWorkspaceSession } from './workspace-session-fixture.mjs'

const DIRECTIONS = Object.freeze({
  ArrowLeft: key('ArrowLeft', 37),
  ArrowUp: key('ArrowUp', 38),
  ArrowRight: key('ArrowRight', 39),
  ArrowDown: key('ArrowDown', 40)
})
const SHORT_SEQUENCE = Object.freeze([
  'ArrowRight', 'ArrowRight', 'ArrowLeft', 'ArrowLeft',
  'ArrowDown', 'ArrowDown', 'ArrowUp', 'ArrowUp'
])
const BURST_SEQUENCE = Object.freeze(
  Array.from(
    { length: 12 },
    () => ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp']
  ).flat()
)

const repoRootPath = getBenchmarkRepoRootPath()
const sidecarPath = process.env.TYLINA_TINYMIST_SIDECAR?.trim() || resolve(
  repoRootPath,
  'target/release',
  process.platform === 'win32' ? 'tylina-tinymist.exe' : 'tylina-tinymist'
)
if (!existsSync(sidecarPath)) {
  throw new Error(`Missing release sidecar at ${sidecarPath}`)
}

const fixturePath = process.env.TYLINA_BENCH_FIXTURE?.trim()
if (!fixturePath) {
  throw new Error('Document navigation smoke requires TYLINA_BENCH_FIXTURE')
}
const fixtureDefinition = readBenchmarkCatalog({
  externalFixturePath: fixturePath,
  externalFixtureName: process.env.TYLINA_BENCH_FIXTURE_NAME,
  externalEditMarker: process.env.TYLINA_BENCH_EDIT_MARKER,
  externalWorkspaceRoot: process.env.TYLINA_BENCH_WORKSPACE_ROOT,
  externalProjectRoot: process.env.TYLINA_BENCH_PROJECT_ROOT
})[0]
const fixture = loadBenchmarkFixture(fixtureDefinition)
const sampleCount = parseSampleCount(process.env.TYLINA_BENCH_SAMPLES, {
  defaultValue: 5,
  minimum: 1
})
const precomputedPoint = await precomputeFixtureDocumentPoint({
  fixture,
  sidecarPath
})
const samples = []

for (let index = 0; index < sampleCount; index += 1) {
  console.log(`[document-navigation] sample ${index + 1}/${sampleCount}`)
  samples.push(await runSample(index))
}

console.log(JSON.stringify({
  schemaVersion: 1,
  fixture: {
    name: fixture.name,
    sourceBytes: fixture.sourceBytes
  },
  samples,
  metrics: {
    initialDocumentPointFeedback: createDurationSummary(
      samples.map((sample) => sample.visibleFeedbackMs)
    ),
    initialDocumentPointTargetState: createDurationSummary(
      samples.map((sample) => sample.targetStateMs)
    ),
    settledDirectionFeedback: createDurationSummary(
      samples.flatMap((sample) => sample.settledDirectionFeedbackMs)
    ),
    directionBurstFeedback: createDurationSummary(
      samples.map((sample) => sample.burstFeedbackMs)
    )
  }
}, null, 2))

async function runSample(sampleIndex) {
  const temporaryRootPath = mkdtempSync(
    join(tmpdir(), `tylina-document-navigation-${sampleIndex}-`)
  )
  const workspacePath = join(temporaryRootPath, 'workspace')
  const userDataPath = join(temporaryRootPath, 'user-data')
  mkdirSync(workspacePath)
  mkdirSync(userDataPath)
  const mainFilePath = materializeElectronFixtureWorkspace({
    fixture,
    workspacePath
  })
  seedElectronWorkspaceSession({
    fixture,
    mainFilePath,
    userDataPath,
    workspacePath
  })
  const originalSource = readFileSync(mainFilePath, 'utf8')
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
  const interactionTrace = []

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
    await installInstrumentation(client)
    await requestCurrentRenderedSnapshot(client)

    const startupSidecarSamples = drainSidecarPerformanceSamples(child)
    const initial = await focusPrecomputedDocumentPoint(client, precomputedPoint)
    const initialSidecarSamples = drainSidecarPerformanceSamples(child)
    const initialState = await waitForVisibleDocumentFeedback(client, {
      description: 'the initial complex-document caret'
    })
    assertMarkerRange(initialState, fixture)
    const expectedPageIndex = initialState.primaryPageIndex
    const expectedSourceRevision = initialState.sourceRevision
    const settledDirectionFeedbackMs = []
    const navigationSidecarSamples = []

    for (const direction of SHORT_SEQUENCE) {
      const before = await readDocumentInteractionFeedback(client)
      const startedAt = performance.now()
      await dispatchKey(client, DIRECTIONS[direction])
      const state = await waitForNextLogicalFeedback(client, {
        before,
        description: `${direction} feedback in the complex document`
      })
      settledDirectionFeedbackMs.push(performance.now() - startedAt)
      const sidecarSamples = drainSidecarPerformanceSamples(child)
      navigationSidecarSamples.push(...sidecarSamples)
      interactionTrace.push({ direction, before, after: state, sidecarSamples })
      assertNavigationState(
        state,
        expectedPageIndex,
        expectedSourceRevision,
        direction
      )
    }

    const beforeBurst = await readDocumentInteractionFeedback(client)
    const burstStartedAt = performance.now()
    for (const direction of BURST_SEQUENCE) {
      await dispatchKey(client, DIRECTIONS[direction])
    }
    const burstState = await waitForStableBurstFeedback(client, {
      before: beforeBurst,
      description: 'the high-frequency direction-key burst feedback'
    })
    const burstFeedbackMs = performance.now() - burstStartedAt
    navigationSidecarSamples.push(...drainSidecarPerformanceSamples(child))
    assertNavigationState(
      burstState,
      expectedPageIndex,
      expectedSourceRevision,
      'direction burst'
    )

    const persistedSource = readFileSync(mainFilePath, 'utf8')
    if (persistedSource !== originalSource) {
      throw new Error('Direction-only navigation changed canonical Typst source')
    }
    if (burstState.errors.length > 0) {
      throw new Error(
        `Direction navigation raised renderer errors: ${JSON.stringify(burstState.errors)}`
      )
    }

    return {
      targetStateMs: initial.targetStateMs,
      visibleFeedbackMs: initial.visibleFeedbackMs,
      initialRange: initialState.selectedRange,
      initialPageIndex: expectedPageIndex,
      startupSidecarSamples,
      initialSidecarSamples,
      navigationSidecarSamples,
      settledDirectionFeedbackMs,
      burstFeedbackMs,
      burstKeyCount: BURST_SEQUENCE.length,
      finalRange: burstState.selectedRange,
      finalPageIndex: burstState.primaryPageIndex,
      renderedEventCount: burstState.eventCount,
      interactionTrace
    }
  } catch (error) {
    const diagnostic = client
      ? await readFeedbackState(client).catch(() => null)
      : null
    throw new Error(
      `${error instanceof Error ? error.message : String(error)}\n` +
      `Diagnostic: ${JSON.stringify(diagnostic)}\n` +
      `Interaction trace: ${JSON.stringify(interactionTrace)}\n` +
      `Electron output:\n${formatElectronFailureOutput(child.readLog())}`
    )
  } finally {
    if (client) {
      await client.send('Browser.close').catch(() => undefined)
      client.close()
    }
    await child.dispose()
    const expectedPrefix = join(tmpdir(), 'tylina-document-navigation-')
    if (!temporaryRootPath.startsWith(expectedPrefix)) {
      throw new Error(`Refusing to remove unexpected path: ${temporaryRootPath}`)
    }
    rmSync(temporaryRootPath, { recursive: true, force: true })
  }
}

function waitForNextLogicalFeedback(client, { before, description }) {
  return waitForDocumentInteractionFeedback(client, {
    ...(before.feedbackSurface === 'lens' || before.feedbackSurface === 'preamble'
      ? {
          previousSignature: before.signature,
          previousFeedbackSurface: before.feedbackSurface,
          previousOwnedSurfaceRange: before.selectedRange
        }
      : {
          afterEventCount: before.eventCount,
          previousSignature: before.signature,
          previousSelectedRange: before.selectedRange,
          previousLogicalSignature: before.logicalSignature
        }),
    requireSettledPreview: true,
    timeoutMs: 5_000,
    description
  })
}

async function waitForStableBurstFeedback(client, { before, description }) {
  const deadline = Date.now() + 15_000
  let lastState = before
  let stableSignature = null
  let stableSince = 0
  while (Date.now() < deadline) {
    lastState = await readDocumentInteractionFeedback(client)
    const usable =
      lastState.eventCount > before.eventCount &&
      lastState.compileStatus === 'success' &&
      !lastState.compileError &&
      lastState.feedbackVisible &&
      lastState.feedbackOwned &&
      lastState.errors.length === 0
    if (usable) {
      const signature = [
        lastState.eventCount,
        lastState.logicalSignature,
        lastState.signature
      ].join('\u001f')
      if (signature !== stableSignature) {
        stableSignature = signature
        stableSince = Date.now()
      } else if (Date.now() - stableSince >= 750) {
        return lastState
      }
    } else {
      stableSignature = null
      stableSince = 0
    }
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error(`${description} did not settle: ${JSON.stringify(lastState)}`)
}

function waitForVisibleDocumentFeedback(client, {
  afterEventCount = -1,
  description
}) {
  return waitForCdpValue(
    client,
    feedbackStateExpression(afterEventCount),
    { timeoutMs: 5_000, pollIntervalMs: 2, description }
  )
}

function readFeedbackState(client) {
  return evaluateCdp(client, feedbackStateExpression(-1, false))
}

function feedbackStateExpression(
  afterEventCount,
  requireVisible = true,
  previousFeedbackSignature = null
) {
  const previousSignature = JSON.stringify(previousFeedbackSignature)
  return `(() => {
    const benchmark = window.__tylinaBenchmark
    const detail = benchmark?.events?.at(-1)?.detail
    const range = detail?.selectedSourceRange
    const primary = document.querySelector(
      '[data-testid="source-caret"][data-primary="true"], ' +
      '[data-testid="source-selection-box"][data-primary="true"]'
    )
    const rect = primary?.getBoundingClientRect()
    const primaryVisible = Boolean(
      rect && (rect.width > 0 || rect.height > 0) &&
      rect.right >= 0 && rect.left <= window.innerWidth &&
      rect.bottom >= 0 && rect.top <= window.innerHeight
    )
    const lens = document.querySelector('[data-testid="source-lens"]')
    const lensRect = lens?.getBoundingClientRect()
    const lensVisible = Boolean(
      lensRect && lensRect.width > 0 && lensRect.height > 0 &&
      lensRect.right >= 0 && lensRect.left <= window.innerWidth &&
      lensRect.bottom >= 0 && lensRect.top <= window.innerHeight
    )
    const lensFocused = Boolean(lens?.contains(document.activeElement))
    const lensCursorGeometry = [...(lens?.querySelectorAll('.cursor') ?? [])]
      .map((node) => {
        const cursorRect = node.getBoundingClientRect()
        return [cursorRect.x, cursorRect.y, cursorRect.width, cursorRect.height]
      })
    const lensSelectionGeometry = [
      ...(lens?.querySelectorAll('.selected-text, .selectionHighlight') ?? [])
    ].map((node) => {
      const selectionRect = node.getBoundingClientRect()
      return [selectionRect.x, selectionRect.y, selectionRect.width, selectionRect.height]
    })
    const inputBridgeFocused = document.activeElement === document.querySelector(
      '[data-testid="document-input-bridge"]'
    )
    const documentSurfaceFocused = document.activeElement === document.querySelector(
      '[data-testid="document-preview"]'
    )
    const lensOpen = Boolean(lens)
    const primaryPageIndex = (
      primary?.closest?.('.typstPage[data-page-index]') ??
      lens?.closest?.('.typstPage[data-page-index]')
    )?.getAttribute('data-page-index') ?? null
    const feedbackSignature = JSON.stringify([
      benchmark?.events?.length ?? 0,
      range?.start.offset ?? null,
      range?.end.offset ?? null,
      lensOpen,
      lensFocused,
      lensCursorGeometry,
      lensSelectionGeometry
    ])
    const state = {
      eventCount: benchmark?.events?.length ?? 0,
      selectedRange: range
        ? [range.start.offset, range.end.offset]
        : null,
      sourceRevision: detail?.sourceRevision ?? null,
      compileStatus: detail?.compileStatus ?? null,
      compileError: detail?.compileError ?? null,
      activeEditingSurface: detail?.activeEditingSurface ?? null,
      renderedPositionCount: detail?.selectedRenderedPositions?.length ?? 0,
      renderedSelectionBoxCount:
        detail?.selectedRenderedSelectionBoxes?.length ?? 0,
      primaryVisible,
      primaryPageIndex,
      lensOpen,
      lensVisible,
      lensFocused,
      inputBridgeFocused,
      documentSurfaceFocused,
      feedbackSignature,
      markerMapping: benchmark?.markerMappingDiagnostic ?? null,
      errors: benchmark?.errors ?? []
    }
    const documentFeedbackReady = state.primaryVisible && (
      state.inputBridgeFocused || state.documentSurfaceFocused
    )
    const lensFeedbackReady = state.lensVisible && state.lensFocused
    const changed = ${previousSignature} === null
      ? state.eventCount > ${afterEventCount}
      : state.feedbackSignature !== ${previousSignature}
    const usable = changed &&
      state.selectedRange &&
      state.compileStatus === 'success' &&
      (documentFeedbackReady || lensFeedbackReady)
    return ${requireVisible ? 'usable ? state : null' : 'state'}
  })()`
}

function assertMarkerRange(state, targetFixture) {
  const [start, end] = state.selectedRange
  const markerStart = targetFixture.editOffset
  const markerEnd = markerStart + targetFixture.editMarker.length
  if (end < markerStart || start > markerEnd) {
    throw new Error(
      `Initial click selected the wrong source range: ${JSON.stringify({
        selectedRange: state.selectedRange,
        markerRange: [markerStart, markerEnd]
      })}`
    )
  }
}

function assertNavigationState(
  state,
  expectedPageIndex,
  expectedSourceRevision,
  label
) {
  if (
    state.sourceRevision !== expectedSourceRevision ||
    state.compileStatus !== 'success' ||
    state.compileError ||
    (
      !state.primaryVisible &&
      !state.lensVisible &&
      !state.feedbackVisible
    ) ||
    (
      !state.inputBridgeFocused &&
      !state.documentSurfaceFocused &&
      !state.lensFocused &&
      !state.bridgeFocused &&
      !state.documentPreviewFocused &&
      !state.feedbackOwned
    ) ||
    String(state.primaryPageIndex) !== String(expectedPageIndex)
  ) {
    throw new Error(
      `${label} lost or misplaced Document feedback: ${JSON.stringify({
        expectedPageIndex,
        state
      })}`
    )
  }
}

function key(name, windowsVirtualKeyCode) {
  return {
    key: name,
    code: name,
    windowsVirtualKeyCode
  }
}
