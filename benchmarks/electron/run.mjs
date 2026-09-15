#!/usr/bin/env node
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import {
  getBenchmarkRepoRootPath,
  loadBenchmarkFixture,
  readBenchmarkCatalog
} from '../lib/catalog.mjs'
import { BENCHMARK_RESULT_PREFIX } from '../lib/report.mjs'
import { createDurationSummary, parseSampleCount } from '../lib/statistics.mjs'
import {
  connectCdp,
  delay,
  evaluateCdp,
  waitForCdpValue
} from './cdp-client.mjs'
import {
  reserveLoopbackPort,
  waitForDevtoolsTarget
} from './devtools-target.mjs'
import {
  createAgentEditPerformanceResult,
  formatAgentEditPerformanceSummary,
  measureAgentEditPerformance
} from './agent-edit-performance.mjs'
import {
  createLensPerformanceResult, formatLensPerformanceSummary, measureLensPerformance
} from './lens-performance.mjs'
import { verifyDocumentChromeLayout } from './chrome-layout.mjs'
import {
  measurePointerDragSelection,
  restorePointerDragSelection
} from './editor-interactions.mjs'
import { formatElectronResultSummary } from './human-output.mjs'
import {
  dispatchKey,
  dispatchKeyBurst,
  dispatchPrintableKey,
  dispatchPrintableTextBurst,
  measureKeyboardSelection,
  measureSourceEdit,
  verifySelectionEnterActivation
} from './source-interactions.mjs'
import {
  focusCurrentDocumentEditTarget,
  focusFixtureEditTarget,
  verifyCompileInputVariant
} from './edit-target.mjs'
import {
  createElectronTracePath,
  startElectronTrace,
  stopElectronTrace
} from './trace.mjs'
import { formatElectronFailureOutput } from './failure-output.mjs'
import { readElectronTraceMetrics } from './trace-analysis.mjs'
import { measureMultiPageViewport } from './viewport.mjs'
import { launchBenchmarkElectron } from './launch-electron.mjs'
import {
  compactRenderedEventHistory,
  installInstrumentation,
  requestCurrentRenderedSnapshot,
  waitForEditorReady
} from './instrumentation.mjs'
import { verifyGeneratedSemanticInteraction } from './generated-semantic-interactions.mjs'
import { verifyDocumentCopyInteraction } from './document-copy-interactions.mjs'
import { verifyCustomTableInteraction } from './custom-table-interactions.mjs'
import {
  verifyCodeModeRawNavigation,
  verifyInlineMarkupBoundaryCycle
} from './inline-markup-interactions.mjs'
import { verifyMultilineParagraphVisualNavigation } from './visual-navigation-interactions.mjs'
import {
  assertPointerDragWorkIsBounded,
  assertTextInputWorkIsBounded,
  assertVisualLineNavigationUsed,
  drainSidecarPerformanceSamples,
  summarizeSidecarRequestCounts,
  summarizePointerDragSidecarSamples
} from './metrics.mjs'
import { createFixtureResult } from './fixture-result.mjs'
import { sampleElectronProcessMemory } from './process-memory.mjs'
import {
  assertRendererMemoryCyclesBounded,
  sampleRendererHeapAfterGc
} from './renderer-memory.mjs'
import {
  measureDocumentImeComposition,
  measureDocumentPaste,
  restoreDocumentAfterIme,
  restoreDocumentAfterPaste,
  verifyConsecutiveDocumentParagraphs
} from './text-input-scenarios.mjs'
import {
  createSymbolPalettePerformanceResult,
  measureSymbolPalettePerformance
} from './symbol-palette-performance.mjs'
import { verifyDocumentCursorSemantics } from './tool-interactions.mjs'
import { materializeElectronFixtureWorkspace } from './workspace-fixture.mjs'
import { verifySameDirectoryRecentEntrySwitch } from './workspace-recent-interactions.mjs'
import {
  seedElectronWorkspaceSession,
  seedSameDirectoryRecentEntries
} from './workspace-session-fixture.mjs'

const repoRootPath = getBenchmarkRepoRootPath()
const sampleCount = parseSampleCount(process.env.TYLINA_BENCH_SAMPLES, {
  defaultValue: 6,
  minimum: 5
})
const profile = process.env.TYLINA_BENCH_PROFILE ?? 'release'
const electronMode = process.env.TYLINA_BENCH_ELECTRON_MODE ?? 'preview'
const agentEditBenchmarkEnabled =
  process.env.TYLINA_BENCH_AGENT_EDIT === '1'
const lensBenchmarkEnabled =
  process.env.TYLINA_BENCH_LENS === '1'
const lensKind = process.env.TYLINA_BENCH_LENS_KIND ?? 'code'
if (!['code', 'math'].includes(lensKind)) throw new Error('Source Lens kind must be code or math')
if (agentEditBenchmarkEnabled && lensBenchmarkEnabled) {
  throw new Error(
    'Agent edit and Source Lens benchmark modes cannot run together'
  )
}
if (electronMode !== 'dev' && electronMode !== 'preview') {
  throw new Error('The real Electron benchmark mode must be dev or preview')
}
const traceDirectory = process.env.TYLINA_BENCH_TRACE_DIR?.trim()
  ? resolve(process.env.TYLINA_BENCH_TRACE_DIR)
  : null
const screenshotDirectory = process.env.TYLINA_BENCH_SCREENSHOT_DIR?.trim()
  ? resolve(process.env.TYLINA_BENCH_SCREENSHOT_DIR)
  : null
if (profile !== 'release') {
  throw new Error('The real Electron benchmark currently requires a release sidecar')
}
const sidecarPath = process.env.TYLINA_TINYMIST_SIDECAR?.trim() || resolve(
  repoRootPath,
  'target/release',
  process.platform === 'win32' ? 'tylina-tinymist.exe' : 'tylina-tinymist'
)
if (!existsSync(sidecarPath)) {
  throw new Error(`Missing release sidecar at ${sidecarPath}`)
}
const fixtures = readBenchmarkCatalog({
  fixtureIds: parseCommaSeparated(process.env.TYLINA_BENCH_FIXTURES),
  externalFixturePath: process.env.TYLINA_BENCH_FIXTURE,
  externalFixtureName: process.env.TYLINA_BENCH_FIXTURE_NAME,
  externalEditMarker: process.env.TYLINA_BENCH_EDIT_MARKER,
  externalSemanticHitStartMarker:
    process.env.TYLINA_BENCH_SEMANTIC_HIT_START_MARKER,
  externalSemanticHitEndMarker:
    process.env.TYLINA_BENCH_SEMANTIC_HIT_END_MARKER,
  externalWorkspaceRoot: process.env.TYLINA_BENCH_WORKSPACE_ROOT,
  externalProjectRoot: process.env.TYLINA_BENCH_PROJECT_ROOT
}).map(loadBenchmarkFixture)

for (const fixture of fixtures) {
  console.log(`[electron:${fixture.id}] launch isolated workspace`)
  const result = await measureFixture(fixture)
  printHumanResult(result)
  console.log(`${BENCHMARK_RESULT_PREFIX}${JSON.stringify(result)}`)
}
if (
  electronMode === 'preview' &&
  !agentEditBenchmarkEnabled &&
  !lensBenchmarkEnabled &&
  !process.env.TYLINA_BENCH_FIXTURE?.trim()
) {
  console.log('[electron:symbol-palette] launch isolated empty Draft')
  const result = await measureSymbolPaletteFixture()
  printHumanResult(result)
  console.log(`${BENCHMARK_RESULT_PREFIX}${JSON.stringify(result)}`)
}

async function measureFixture(fixture) {
  const temporaryRootPath = mkdtempSync(join(tmpdir(), 'tylina-electron-bench-'))
  const workspacePath = join(temporaryRootPath, 'workspace')
  const userDataPath = join(temporaryRootPath, 'user-data')
  mkdirSync(workspacePath)
  mkdirSync(userDataPath)
  const mainFilePath = materializeElectronFixtureWorkspace({
    fixture,
    workspacePath
  })
  const verifiesSameDirectoryRecentEntrySwitch = fixture.id === 'inline-markup'
  const alternateMainFilePath = verifiesSameDirectoryRecentEntrySwitch
    ? join(workspacePath, 'alternate.typ')
    : null
  if (verifiesSameDirectoryRecentEntrySwitch) {
    writeFileSync(alternateMainFilePath, [
      '#set page(width: 12cm, height: 16cm, margin: 1cm)',
      '= Alternate main',
      '#lorem(1200)'
    ].join('\n'))
    seedSameDirectoryRecentEntries({
      fixture,
      mainFilePath,
      userDataPath,
      workspacePath
    })
  } else if (fixture.workspaceRoot) {
    seedElectronWorkspaceSession({
      fixture,
      mainFilePath,
      userDataPath,
      workspacePath
    })
  }
  if (agentEditBenchmarkEnabled) {
    seedPerformanceAgent(userDataPath)
  }
  const remoteDebuggingPort = await reserveLoopbackPort()
  const child = launchBenchmarkElectron({
    electronMode,
    repoRootPath,
    sidecarPath,
    mainFilePath:
      fixture.workspaceRoot || verifiesSameDirectoryRecentEntrySwitch
        ? null
        : mainFilePath,
    userDataPath,
    remoteDebuggingPort
  })
  let client
  let traceActive = false
  const tracePath = traceDirectory
    ? createElectronTracePath(traceDirectory, fixture.id)
    : null

  try {
    const target = await waitForDevtoolsTarget(remoteDebuggingPort, child)
    client = await connectCdp(target.webSocketDebuggerUrl)
    await client.send('Runtime.enable')
    await client.send('Page.enable')
    await client.send('Page.bringToFront')
    await client.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        window.__tylinaIncrementalSvgPerformanceSamples = []
        window.__tylinaIncrementalSvgPerformanceObserver = (sample) => {
          window.__tylinaIncrementalSvgPerformanceSamples.push({
            ...sample,
            observedAt: performance.now()
          })
        }
        window.__tylinaDocumentFeedbackPerformanceSamples = []
        window.__tylinaDocumentFeedbackPerformanceObserver = (sample) => {
          window.__tylinaDocumentFeedbackPerformanceSamples.push({
            ...sample,
            observedAt: performance.now()
          })
        }
        window.__tylinaDocumentInteractionPerformanceSamples = []
        window.__tylinaDocumentInteractionPerformanceObserver = (sample) => {
          window.__tylinaDocumentInteractionPerformanceSamples.push({
            ...sample,
            observedAt: performance.now()
          })
        }
        window.__tylinaEditorCompileRequestSamples = []
        window.__tylinaEditorCompileRequestObserver = (sample) => {
          window.__tylinaEditorCompileRequestSamples.push({
            ...sample,
            observedAt: performance.now()
          })
        }
        window.__tylinaDocumentPasteSamples = []
        window.__tylinaDocumentPasteObserver = (sample) => {
          window.__tylinaDocumentPasteSamples.push({
            ...sample,
            observedAt: performance.now()
          })
        }
      })()`
    })
    await client.send('Page.reload', { ignoreCache: true })
    const browserVersion = await client.send('Browser.getVersion')
    await waitForEditorReady(client, { mainFilePath })
    console.log(`[electron:${fixture.id}] editor ready`)
    const documentCursors = await verifyDocumentCursorSemantics(client)
    console.log(
      `[electron:${fixture.id}] Document cursor semantics ` +
      JSON.stringify(documentCursors)
    )
    const chromeLayout = await verifyDocumentChromeLayout(client)
    console.log(
      `[electron:${fixture.id}] Document chrome layout ` +
      JSON.stringify(chromeLayout)
    )
    if (verifiesSameDirectoryRecentEntrySwitch) {
      const workspaceSwitch = await verifySameDirectoryRecentEntrySwitch(client, {
        alternateMainFilePath,
        mainFilePath
      })
      console.log(
        `[electron:${fixture.id}] same-directory recent switch ` +
        JSON.stringify(workspaceSwitch)
      )
    }
    await installInstrumentation(client)
    await requestCurrentRenderedSnapshot(client)
    const initialEditTarget = await focusFixtureEditTarget(client, {
      markerOffset: fixture.editOffset,
      markerLength: fixture.editMarker.length,
      workspaceRootPath: workspacePath,
      mainFilePath,
      source: fixture.source
    })
    const processMemoryCheckpoints = {}
    const rendererHeapCheckpoints = {}
    const interactionObservations = {
      initialDocumentPoint: {
        feedbackMs: initialEditTarget.initialFeedbackMs
      }
    }
    const recordSemanticMemoryCheckpoint = async (name) => {
      await compactRenderedEventHistory(client)
      rendererHeapCheckpoints[name] = await sampleRendererHeapAfterGc(client)
      processMemoryCheckpoints[name] =
        sampleElectronProcessMemory(child.process.pid)
    }
    if (fixture.expectedCompileInputVariant) {
      await verifyCompileInputVariant(
        client,
        fixture.expectedCompileInputVariant
      )
    }
    const semanticInteractionTargets = [
      ...(fixture.semanticHitStartOffset === undefined
        ? []
        : [{
            id: 'generated-content',
            startOffset: fixture.semanticHitStartOffset,
            endOffset: fixture.semanticHitEndOffset
          }]),
      ...fixture.semanticInteractionTargets
    ]
    if (semanticInteractionTargets.length > 0) {
      await recordSemanticMemoryCheckpoint('beforeGeneratedSemantic')
      const semanticInteractions = []
      for (const target of semanticInteractionTargets) {
        const repeatCount = target.repeatCount ?? 1
        for (let repeatIndex = 0; repeatIndex < repeatCount; repeatIndex += 1) {
          const isFirstTarget = semanticInteractions.length === 0
          const interaction = {
            id: repeatCount === 1
              ? target.id
              : `${target.id}-${repeatIndex + 1}`,
            ...await verifyGeneratedSemanticInteraction(client, {
              startOffset: target.startOffset,
              endOffset: target.endOffset,
              workspaceRootPath: workspacePath,
              mainFilePath,
              source: fixture.source,
              ...(isFirstTarget
                ? {
                    onSelectionVerified: () =>
                      recordSemanticMemoryCheckpoint('afterGeneratedSelection'),
                    onLensClosed: () =>
                      recordSemanticMemoryCheckpoint('afterGeneratedLens')
                  }
                : {})
            })
          }
          semanticInteractions.push(interaction)
          await compactRenderedEventHistory(client)
        }
        if (target.memoryCheckpoint) {
          await recordSemanticMemoryCheckpoint(target.memoryCheckpoint)
        }
      }
      await recordSemanticMemoryCheckpoint('afterGeneratedSemantic')
      interactionObservations.generatedSemantic = semanticInteractions
      console.log(
        `[electron:${fixture.id}] generated semantic interactions ` +
        JSON.stringify(semanticInteractions)
      )
      await focusFixtureEditTarget(client, {
        markerOffset: fixture.editOffset,
        markerLength: fixture.editMarker.length,
        workspaceRootPath: workspacePath,
        mainFilePath,
        source: fixture.source
      })
    }
    if (fixture.documentCopyTargets.length > 0) {
      const copyInteractions = []
      for (const target of fixture.documentCopyTargets) {
        copyInteractions.push({
          id: target.id,
          ...await verifyDocumentCopyInteraction(client, {
            startOffset: target.startOffset,
            endOffset: target.endOffset,
            workspaceRootPath: workspacePath,
            mainFilePath,
            source: fixture.source
          })
        })
      }
      interactionObservations.documentCopy = copyInteractions
      console.log(
        `[electron:${fixture.id}] Document structural copies ` +
        JSON.stringify(copyInteractions)
      )
    }
    if (fixture.customTableCellMarker !== undefined) {
      const customTable = await verifyCustomTableInteraction(client, {
        source: fixture.source,
        cellMarker: fixture.customTableCellMarker,
        cellReplacement: fixture.customTableCellReplacement,
        expandedColumnsMarker: fixture.customTableExpandedColumnsMarker,
        preservedMarkers: fixture.customTablePreservedMarkers,
        replacementStartMarker: fixture.customTableReplacementStartMarker,
        replacementEndMarker: fixture.customTableReplacementEndMarker,
        captionEditable: fixture.customTableCaptionEditable,
        workspaceRootPath: workspacePath,
        mainFilePath,
        readPersistedSource: () => readFileSync(mainFilePath, 'utf8')
      })
      interactionObservations.customTable = customTable
      console.log(
        `[electron:${fixture.id}] custom table interaction ` +
        JSON.stringify(customTable)
      )
    }
    if (
      fixture.documentCopyTargets.length > 0 ||
      fixture.customTableCellMarker !== undefined
    ) {
      await focusFixtureEditTarget(client, {
        markerOffset: fixture.editOffset,
        markerLength: fixture.editMarker.length,
        workspaceRootPath: workspacePath,
        mainFilePath,
        source: fixture.source
      })
    }
    if (fixture.id === 'inline-markup') {
      const cycle = await verifyInlineMarkupBoundaryCycle(client, {
        source: fixture.source, workspaceRootPath: workspacePath, mainFilePath,
        initialMarkerOffset: fixture.editOffset,
        initialMarkerLength: fixture.editMarker.length,
        readPersistedSource: () => readFileSync(mainFilePath, 'utf8')
      })
      console.log(`[electron:${fixture.id}] marker boundary cycle ${JSON.stringify(cycle)}`)
      child.clearLog()
      const visualNavigation = await verifyMultilineParagraphVisualNavigation(client, {
        source: fixture.source,
        marker: 'crosses inline markup',
        workspaceRootPath: workspacePath,
        mainFilePath
      })
      assertVisualLineNavigationUsed(drainSidecarPerformanceSamples(child))
      console.log(
        `[electron:${fixture.id}] multiline visual navigation ` +
        JSON.stringify(visualNavigation)
      )
      await focusFixtureEditTarget(client, {
        markerOffset: fixture.editOffset,
        markerLength: fixture.editMarker.length,
        workspaceRootPath: workspacePath,
        mainFilePath,
        source: fixture.source
      })
      await verifyCompileInputVariant(client, 'inline-markup-source')
    }
    if (fixture.id === 'fletcher') {
      child.clearLog()
      const rawNavigation = await verifyCodeModeRawNavigation(client, {
        source: fixture.source,
        workspaceRootPath: workspacePath,
        mainFilePath,
        readPersistedSource: () => readFileSync(mainFilePath, 'utf8')
      })
      const navigationLog = child.readLog()
      if (
        navigationLog.includes(
          "Error occurred in handler for 'tylina:document-intelligence:"
        )
      ) {
        throw new Error(
          'Code-mode raw arrow navigation emitted an IPC handler error: ' +
          navigationLog
        )
      }
      child.clearLog()
      console.log(
        `[electron:${fixture.id}] code-mode raw navigation ` +
        JSON.stringify(rawNavigation)
      )
      await focusFixtureEditTarget(client, {
        markerOffset: fixture.editOffset,
        markerLength: fixture.editMarker.length,
        workspaceRootPath: workspacePath,
        mainFilePath,
        source: fixture.source
      })
    }
    console.log(`[electron:${fixture.id}] edit target focused`)
    child.clearLog()
    if (agentEditBenchmarkEnabled) {
      if (tracePath) {
        await startElectronTrace(client)
        traceActive = true
        console.log(`[electron:${fixture.id}] Agent A/B trace started`)
      }
      const measurement = await measureAgentEditPerformance({
        client,
        sampleCount,
        focusEditTarget: () => focusCurrentDocumentEditTarget(client)
      })
      const dimensions = await evaluateCdp(client, `(() => ({
        pages: document.querySelectorAll('.typst-page').length,
        domElements:
          document.querySelectorAll('.typstIncrementalSvgRoot svg *').length,
        chromiumUserAgent: navigator.userAgent
      }))()`)
      let traceMetrics = {}
      if (tracePath) {
        await stopElectronTrace(client, tracePath)
        traceActive = false
        traceMetrics = readElectronTraceMetrics(tracePath)
        console.log(`[electron:${fixture.id}] trace saved: ${tracePath}`)
      }
      return createAgentEditPerformanceResult({
        fixture,
        browserVersion,
        dimensions,
        measurement,
        traceMetrics,
        tracePath,
        environment: {
          repoRootPath,
          electronMode,
          profile,
          sampleCount
        }
      })
    }
    if (lensBenchmarkEnabled) {
      if (tracePath) {
        await startElectronTrace(client)
        traceActive = true
        console.log(`[electron:${fixture.id}] Source Lens trace started`)
      }
      const measurement = await measureLensPerformance({
        client,
        sampleCount,
        kind: lensKind,
        focusEditTarget: () => focusCurrentDocumentEditTarget(client)
      })
      const dimensions = await evaluateCdp(client, `(() => ({
        pages: document.querySelectorAll('.typst-page').length,
        domElements:
          document.querySelectorAll('.typstIncrementalSvgRoot svg *').length,
        chromiumUserAgent: navigator.userAgent
      }))()`)
      let traceMetrics = {}
      if (tracePath) {
        await stopElectronTrace(client, tracePath)
        traceActive = false
        traceMetrics = readElectronTraceMetrics(tracePath)
        console.log(`[electron:${fixture.id}] trace saved: ${tracePath}`)
      }
      return createLensPerformanceResult({
        fixture,
        browserVersion,
        dimensions,
        measurement,
        traceMetrics,
        tracePath,
        environment: {
          repoRootPath,
          electronMode,
          profile,
          sampleCount
        }
      })
    }
    if (fixture.id === 'small') {
      const consecutiveParagraphs = await verifyConsecutiveDocumentParagraphs(
        client,
        {
          source: fixture.source,
          readPersistedSource: () => readFileSync(mainFilePath, 'utf8')
        }
      )
      console.log(
        `[electron:${fixture.id}] consecutive paragraph slots ` +
        JSON.stringify(consecutiveParagraphs)
      )
      await focusCurrentDocumentEditTarget(client)
      await verifySelectionEnterActivation(client)
      console.log(`[electron:${fixture.id}] rapid selection Enter activation verified`)
      drainSidecarPerformanceSamples(child)
      child.clearLog()
    }
    if (tracePath) {
      await startElectronTrace(client)
      traceActive = true
      console.log(`[electron:${fixture.id}] trace started`)
    }

    const insertSamples = []
    const removeSamples = []
    const burstInsertSamples = []
    const burstRemoveSamples = []
    const pasteSamples = []
    const imeSamples = []
    const selectionSamples = []
    const pointerDragSamples = []
    const pointerDragSingleMoveSamples = []
    const pointerDragPacedSamples = []
    const mainSidecarSamples = []
    const processMemorySamples = [
      sampleElectronProcessMemory(child.process.pid)
    ]
    for (let index = 0; index < sampleCount; index += 1) {
      console.log(`[electron:${fixture.id}] sample ${index + 1}/${sampleCount}`)
      insertSamples.push(await measureSourceEdit(
        client,
        () => dispatchPrintableKey(client, 'x'),
        { expectedCaretDelta: 1, traceLabel: 'input' }
      ))
      removeSamples.push(await measureSourceEdit(client, () => dispatchKey(client, {
        key: 'Backspace',
        code: 'Backspace',
        windowsVirtualKeyCode: 8
      }), { expectedCaretDelta: -1, traceLabel: 'backspace' }))
      selectionSamples.push(await measureKeyboardSelection(client))
    }
    mainSidecarSamples.push(...drainSidecarPerformanceSamples(child))
    processMemorySamples.push(sampleElectronProcessMemory(child.process.pid))
    for (let index = 0; index < sampleCount; index += 1) {
      console.log(
        `[electron:${fixture.id}] input burst ${index + 1}/${sampleCount}`
      )
      const insert = await captureSourceEditSample(
        client,
        child,
        () => dispatchPrintableTextBurst(client, 'perf'),
        {
          expectedCaretDelta: 4,
          expectedRevisionDelta: 4,
          traceLabel: 'burst-input'
        }
      )
      burstInsertSamples.push(insert.edit)
      mainSidecarSamples.push(...insert.sidecarSamples)
      const remove = await captureSourceEditSample(
        client,
        child,
        () => dispatchKeyBurst(client, {
          key: 'Backspace',
          code: 'Backspace',
          windowsVirtualKeyCode: 8
        }, 4),
        {
          expectedCaretDelta: -4,
          expectedRevisionDelta: 4,
          traceLabel: 'burst-backspace'
        }
      )
      burstRemoveSamples.push(remove.edit)
      mainSidecarSamples.push(...remove.sidecarSamples)
    }
    console.log(
      `[electron:${fixture.id}] source phase ` +
      JSON.stringify({
        inputCanonicalAccept: createDurationSummary(
          insertSamples.map((sample) => sample.canonicalAcceptMs)
        ),
        inputPreview: createDurationSummary(
          insertSamples.map((sample) => sample.previewMs)
        ),
        inputFeedback: createDurationSummary(
          insertSamples.map((sample) => sample.feedbackMs)
        ),
        burstInputFinalCanonicalAccept: createDurationSummary(
          burstInsertSamples.map((sample) => sample.finalCanonicalAcceptMs)
        ),
        burstInputPreview: createDurationSummary(
          burstInsertSamples.map((sample) => sample.previewMs)
        )
      })
    )
    for (let index = 0; index < sampleCount; index += 1) {
      console.log(
        `[electron:${fixture.id}] paste and IME ${index + 1}/${sampleCount}`
      )
      const textInput = await captureTextInputSamples(client, child)
      pasteSamples.push(textInput.paste)
      imeSamples.push(textInput.ime)
      mainSidecarSamples.push(...textInput.sidecarSamples)
      processMemorySamples.push(sampleElectronProcessMemory(child.process.pid))
    }
    assertTextInputWorkIsBounded({ pasteSamples, imeSamples })
    for (let index = 0; index < sampleCount; index += 1) {
      console.log(
        `[electron:${fixture.id}] pointer drag ${index + 1}/${sampleCount}`
      )
      const { pointerDrag, actionSidecarSamples } =
        await capturePointerDragSample(client, child)
      mainSidecarSamples.push(...actionSidecarSamples)
      pointerDragSamples.push({
        ...pointerDrag,
        ...summarizePointerDragSidecarSamples(actionSidecarSamples)
      })
    }
    for (let index = 0; index < sampleCount; index += 1) {
      console.log(
        `[electron:${fixture.id}] single-move drag ${index + 1}/${sampleCount}`
      )
      const { pointerDrag, actionSidecarSamples } =
        await capturePointerDragSample(client, child, { moveCount: 1 })
      mainSidecarSamples.push(...actionSidecarSamples)
      pointerDragSingleMoveSamples.push({
        ...pointerDrag,
        ...summarizePointerDragSidecarSamples(actionSidecarSamples)
      })
    }
    for (let index = 0; index < sampleCount; index += 1) {
      console.log(
        `[electron:${fixture.id}] paced pointer drag ${index + 1}/${sampleCount}`
      )
      const { pointerDrag, actionSidecarSamples } =
        await capturePointerDragSample(client, child, {
          moveCount: 6,
          moveIntervalMs: 12,
          releaseDelayMs: 12
        })
      mainSidecarSamples.push(...actionSidecarSamples)
      pointerDragPacedSamples.push({
        ...pointerDrag,
        ...summarizePointerDragSidecarSamples(actionSidecarSamples)
      })
    }
    assertPointerDragWorkIsBounded([
      ...pointerDragSamples,
      ...pointerDragSingleMoveSamples,
      ...pointerDragPacedSamples
    ])
    processMemorySamples.push(sampleElectronProcessMemory(child.process.pid))
    await focusFixtureEditTarget(client, {
      markerOffset: fixture.editOffset,
      markerLength: fixture.editMarker.length,
      workspaceRootPath: workspacePath,
      mainFilePath,
      source: fixture.source
    })
    if (fixture.id === 'touying') {
      await recordSemanticMemoryCheckpoint('slidesBeforeOpen')
    }
    const viewportSamples = await measureMultiPageViewport(client, sampleCount, {
      fixtureId: fixture.id,
      fixtureSource: fixture.source,
      slidesMemoryCycleCount: fixture.id === 'touying' ? 3 : 1,
      onSlidesModeCheckpoint: fixture.id === 'touying'
        ? (name) => recordSemanticMemoryCheckpoint(`slides${name[0].toUpperCase()}${name.slice(1)}`)
        : undefined,
      screenshotDirectory
    })
    if (fixture.id === 'touying') {
      assertRendererMemoryCyclesBounded(rendererHeapCheckpoints)
    }
    const viewportSidecarSamples = drainSidecarPerformanceSamples(child)
    assertVisualLineNavigationUsed(viewportSidecarSamples)
    mainSidecarSamples.push(...viewportSidecarSamples)
    processMemorySamples.push(sampleElectronProcessMemory(child.process.pid))
    const dimensions = await evaluateCdp(client, `(() => ({
      pages: document.querySelectorAll('.typst-page').length,
      domElements: document.querySelectorAll('.typstIncrementalSvgRoot svg *').length,
      chromiumUserAgent: navigator.userAgent
    }))()`)
    let traceMetrics = {}
    if (tracePath) {
      console.log(`[electron:${fixture.id}] exporting trace`)
      await stopElectronTrace(client, tracePath)
      traceActive = false
      traceMetrics = readElectronTraceMetrics(tracePath)
      console.log(`[electron:${fixture.id}] trace saved: ${tracePath}`)
    }
    return createFixtureResult({
      fixture,
      browserVersion,
      dimensions,
      samples: {
        insert: insertSamples,
        remove: removeSamples,
        burstInsert: burstInsertSamples,
        burstRemove: burstRemoveSamples,
        paste: pasteSamples,
        ime: imeSamples,
        selection: selectionSamples,
        pointerDrag: pointerDragSamples,
        pointerDragSingleMove: pointerDragSingleMoveSamples,
        pointerDragPaced: pointerDragPacedSamples
      },
      viewportSamples,
      mainSidecarSamples,
      processMemorySamples,
      processMemoryCheckpoints,
      rendererHeapCheckpoints,
      interactionObservations,
      tracePath,
      traceMetrics,
      environment: {
        repoRootPath,
        electronMode,
        profile,
        sampleCount
      }
    })
  } catch (error) {
    if (client && traceActive && tracePath) {
      await stopElectronTrace(client, tracePath).catch(() => undefined)
      traceActive = false
    }
    const log = formatElectronFailureOutput(child.readLog())
    throw new Error(
      `${error instanceof Error ? error.message : String(error)}\n` +
      `Electron output:\n${log}`
    )
  } finally {
    if (client) {
      await client.send('Browser.close').catch(() => undefined)
      client.close()
    }
    await child.dispose()
    removeTemporaryRoot(temporaryRootPath)
  }
}

async function measureSymbolPaletteFixture() {
  const temporaryRootPath = mkdtempSync(
    join(tmpdir(), 'tylina-electron-symbol-bench-')
  )
  const userDataPath = join(temporaryRootPath, 'user-data')
  mkdirSync(userDataPath)
  const remoteDebuggingPort = await reserveLoopbackPort()
  const child = launchBenchmarkElectron({
    electronMode,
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
    const browserVersion = await client.send('Browser.getVersion')
    await waitForEditorReady(client)
    await installInstrumentation(client)
    const measurement = await measureSymbolPalettePerformance({
      client,
      sampleCount
    })
    return createSymbolPalettePerformanceResult({
      browserVersion,
      measurement,
      environment: { electronMode, profile, sampleCount }
    })
  } catch (error) {
    const log = formatElectronFailureOutput(child.readLog())
    throw new Error(
      `${error instanceof Error ? error.message : String(error)}\n` +
      `Electron output:\n${log}`
    )
  } finally {
    if (client) {
      await client.send('Browser.close').catch(() => undefined)
      client.close()
    }
    await child.dispose()
    removeTemporaryRoot(temporaryRootPath)
  }
}

async function captureSourceEditSample(
  client,
  child,
  dispatchInput,
  expectations
) {
  const edit = await measureSourceEdit(client, dispatchInput, expectations)
  const sidecarSamples = drainSidecarPerformanceSamples(child)
  return {
    edit: {
      ...edit,
      requestCounts: summarizeSidecarRequestCounts(sidecarSamples)
    },
    sidecarSamples
  }
}

async function captureTextInputSamples(client, child) {
  drainSidecarPerformanceSamples(child)
  const measuredPaste = await measureDocumentPaste(client)
  const pasteSidecarSamples = drainSidecarPerformanceSamples(child)
  const paste = {
    ...measuredPaste.edit,
    requestCounts: summarizeSidecarRequestCounts(pasteSidecarSamples),
    sidecarSamples: pasteSidecarSamples
  }
  await restoreDocumentAfterPaste(client)
  drainSidecarPerformanceSamples(child)

  const measuredIme = await measureDocumentImeComposition(client)
  const imeSidecarSamples = drainSidecarPerformanceSamples(child)
  const ime = {
    draft: measuredIme.draft,
    commit: measuredIme.commit,
    requestCounts: summarizeSidecarRequestCounts(imeSidecarSamples),
    sidecarSamples: imeSidecarSamples,
    compileRequestSamples: [
      ...(measuredIme.draft.compileRequestSamples ?? []),
      ...(measuredIme.commit.compileRequestSamples ?? [])
    ]
  }
  await restoreDocumentAfterIme(client, measuredIme.text)
  drainSidecarPerformanceSamples(child)
  return {
    paste,
    ime,
    sidecarSamples: [...pasteSidecarSamples, ...imeSidecarSamples]
  }
}

async function capturePointerDragSample(client, child, options) {
  const pointerDrag = await measurePointerDragSelection(client, options)
  await delay(25)
  const actionSidecarSamples = drainSidecarPerformanceSamples(child)
  await restorePointerDragSelection(client, pointerDrag)
  await delay(25)
  drainSidecarPerformanceSamples(child)
  return { pointerDrag, actionSidecarSamples }
}

function seedPerformanceAgent(userDataPath) {
  const versionPath = join(userDataPath, 'v1')
  mkdirSync(versionPath, { recursive: true })
  writeFileSync(join(versionPath, 'agents.json'), `${JSON.stringify({
    version: 1,
    agents: [{
      id: 'configured-performance',
      name: 'Performance Agent',
      command: process.execPath,
      args: [resolve(
        repoRootPath,
        'tests/fixtures/acp-performance-agent.mjs'
      )]
    }]
  }, null, 2)}\n`)
}

function removeTemporaryRoot(path) {
  const expectedPrefixes = [
    'tylina-electron-bench-',
    'tylina-electron-symbol-bench-'
  ].map((prefix) => join(tmpdir(), prefix))
  if (!expectedPrefixes.some((prefix) => path.startsWith(prefix))) {
    throw new Error(`Refusing to remove unexpected benchmark path: ${path}`)
  }
  rmSync(path, { recursive: true, force: true })
}

function parseCommaSeparated(value) {
  return value
    ?.split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
}

function printHumanResult(result) {
  const lines =
    agentEditBenchmarkEnabled
      ? formatAgentEditPerformanceSummary(result)
      : lensBenchmarkEnabled
        ? formatLensPerformanceSummary(result)
        : formatElectronResultSummary(result)
  for (const line of lines) console.log(line)
}
