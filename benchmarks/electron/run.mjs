#!/usr/bin/env node
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { createServer } from 'node:net'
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
  readCdpTargets,
  waitForCdpValue
} from './cdp-client.mjs'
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
import { verifyInlineMarkupBoundaryCycle } from './inline-markup-interactions.mjs'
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
  if (verifiesSameDirectoryRecentEntrySwitch) {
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
    await waitForEditorReady(client)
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
      const workspaceSwitch = await verifySameDirectoryRecentEntrySwitch(client)
      console.log(
        `[electron:${fixture.id}] same-directory recent switch ` +
        JSON.stringify(workspaceSwitch)
      )
    }
    await installInstrumentation(client)
    await focusFixtureEditTarget(client, {
      markerOffset: fixture.editOffset,
      markerLength: fixture.editMarker.length,
      workspaceRootPath: workspacePath,
      mainFilePath,
      source: fixture.source
    })
    if (fixture.expectedCompileInputVariant) {
      await verifyCompileInputVariant(
        client,
        fixture.expectedCompileInputVariant
      )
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
    const viewportSamples = await measureMultiPageViewport(client, sampleCount, {
      fixtureId: fixture.id,
      screenshotDirectory
    })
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

async function waitForEditorReady(client) {
  try {
    await waitForCdpValue(
      client,
      `(() => {
        const root = document.querySelector('[data-testid="tylina-root"]')
        return Boolean(
          root?.dataset.compileStatus === 'success' &&
          document.querySelector('.typstIncrementalSvgRoot svg') &&
          document.querySelector('.typst-page-inner[data-page-number="0"]')
        )
      })()`,
      { timeoutMs: 60_000, description: 'the real Electron document preview' }
    )
  } catch (error) {
    const rendererState = await evaluateCdp(client, `(() => {
      const root = document.querySelector('[data-testid="tylina-root"]')
      return {
        rootPresent: Boolean(root),
        compileStatus: root?.dataset.compileStatus ?? null,
        previewKind: root?.dataset.previewKind ?? null,
        recoveryText:
          document.querySelector('.rootErrorRecovery')?.textContent?.trim() ?? null,
        compileError:
          document.querySelector('[data-testid="preview-first-render-error"]')
            ?.textContent?.trim() ??
          document.querySelector('[data-testid="compile-notice"]')
            ?.textContent?.trim() ??
          null,
        bodyText: document.body?.innerText?.slice(0, 800) ?? null
      }
    })()`).catch(() => null)
    throw new Error(
      `${error instanceof Error ? error.message : String(error)}; ` +
      `renderer state: ${JSON.stringify(rendererState)}`
    )
  }
}

async function installInstrumentation(client) {
  await evaluateCdp(client, `(() => {
    const state = {
      events: [],
      mutations: [],
      pointerEvents: [],
      collectPointerEvents: false,
      pointerActionId: 0,
      pointerActionLabel: 'unassigned',
      pointerEventSequence: 0,
      activePointerEventIds: {},
      sourceActionId: 0,
      activeSourceAction: null,
      actionStartedAt: 0,
      baseRevision: 0,
      baseGeneration: 0,
      eventSequence: 0,
      lastEvent: null,
      errors: []
    }
    window.__tylinaBenchmark = state
    window.addEventListener('tylina:rendered', (event) => {
      const t = performance.now()
      state.eventSequence += 1
      state.lastEvent = {
        sequence: state.eventSequence,
        t,
        detail: event.detail
      }
      state.events.push({ t, detail: event.detail })
      const action = state.activeSourceAction
      if (!action) return
      const { detail } = event
      const markStage = (stage) => {
        if (action.markedStages[stage]) return
        action.markedStages[stage] = true
        performance.mark(
          \`tylina:source:\${action.label}:\${action.id}:stage:\${stage}\`
        )
      }
      if (
        action.trackCanonicalStages &&
        detail.sourceRevision > state.baseRevision
      ) {
        markStage('first-canonical')
      }
      if (
        action.trackCanonicalStages &&
        detail.sourceRevision >= action.targetRevision
      ) {
        markStage('final-canonical')
      }
      if (
        detail.sourceRevision >= action.targetRevision &&
        detail.previewSourceRevision ===
          detail.sourceRevision +
            (detail.compileInputVariant === 'canonical' ? 0 : 1) &&
        detail.previewRenderGeneration > state.baseGeneration &&
        detail.compileStatus === 'success'
      ) {
        markStage('preview')
        if (detail.selectedRenderedPositions.length > 0) {
          markStage('feedback')
        }
      }
    })
    window.addEventListener('error', (event) => {
      state.errors.push({
        type: 'error',
        message: event.message,
        stack: event.error?.stack ?? null
      })
    })
    window.addEventListener('unhandledrejection', (event) => {
      state.errors.push({
        type: 'unhandledrejection',
        message: event.reason instanceof Error
          ? event.reason.message
          : String(event.reason),
        stack: event.reason instanceof Error ? event.reason.stack ?? null : null
      })
    })
    for (const type of ['pointerdown', 'pointermove', 'pointerup']) {
      const recordPointerEvent = (phase) => {
        if (!state.collectPointerEvents) return
        const eventId = phase === 'start'
          ? ++state.pointerEventSequence
          : state.activePointerEventIds[type]
        if (!eventId) return
        if (phase === 'start') {
          state.activePointerEventIds[type] = eventId
        } else {
          delete state.activePointerEventIds[type]
        }
        const t = performance.now()
        state.pointerEvents.push({ type, phase, t })
        performance.mark(
          \`tylina:pointer:\${state.pointerActionLabel}:\${state.pointerActionId}:\` +
          \`\${eventId}:\${type}:\${phase}\`
        )
      }
      document.addEventListener(type, () => recordPointerEvent('start'), true)
      document.addEventListener(type, () => recordPointerEvent('end'))
    }
    const root = document.querySelector('.typstIncrementalSvgRoot')
    state.observer = new MutationObserver((records) => {
      const touchesSvg = records.some((record) => {
        if (record.target instanceof SVGElement) return true
        return [...record.addedNodes, ...record.removedNodes].some(
          (node) => node instanceof SVGElement || node?.querySelector?.('svg')
        )
      })
      state.mutations.push({
        t: performance.now(),
        records: records.length,
        touchesSvg
      })
    })
    state.observer.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true
    })
    return true
  })()`)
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
        'apps/desktop/tests/fixtures/acp-performance-agent.mjs'
      )]
    }]
  }, null, 2)}\n`)
}

async function waitForDevtoolsTarget(port, child) {
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    if (child.process.exitCode !== null || child.process.signalCode !== null) {
      throw new Error('Electron exited before exposing a DevTools target')
    }
    try {
      const targets = await readCdpTargets(port)
      const target = targets.find(
        (candidate) =>
          candidate.type === 'page' &&
          candidate.webSocketDebuggerUrl &&
          !candidate.url.startsWith('devtools://')
      )
      if (target) return target
    } catch {
      // The debugging endpoint is not listening yet.
    }
    await delay(100)
  }
  throw new Error('Timed out waiting for the Electron DevTools target')
}

function reserveLoopbackPort() {
  return new Promise((resolvePort, reject) => {
    const server = createServer()
    server.unref()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : null
      server.close((error) => {
        if (error) reject(error)
        else if (!port) reject(new Error('Cannot reserve a loopback port'))
        else resolvePort(port)
      })
    })
  })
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
