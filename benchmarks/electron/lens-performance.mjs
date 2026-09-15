import { posix, relative, sep } from 'node:path'

import {
  createDurationSummary,
  createValueSummary
} from '../lib/statistics.mjs'
import {
  delay,
  evaluateCdp,
  waitForCdpValue
} from './cdp-client.mjs'
import {
  dispatchKey,
  measureSourceDraft,
  measureSourceEdit
} from './source-interactions.mjs'
import { verifySourceLensEdgeResize } from './lens-resize-interactions.mjs'

const LENS_SCENARIOS = {
  code: {
    label: 'Source Lens',
    trigger: shiftedDigit('#', 'Digit3', '3', 51),
    draftInsertion: '[]',
    committedLength: 3
  },
  math: {
    label: 'Typst math Lens',
    trigger: shiftedDigit('$', 'Digit4', '4', 52),
    draftInsertion: 'alpha + beta',
    committedLength: '$alpha + beta$'.length
  }
}
const UNDO_KEY = {
  key: 'z',
  code: 'KeyZ',
  windowsVirtualKeyCode: 90,
  modifiers: process.platform === 'darwin' ? 4 : 2
}

function shiftedDigit(key, code, unmodifiedText, virtualKeyCode) {
  return {
    key,
    code,
    text: key,
    unmodifiedText,
    windowsVirtualKeyCode: virtualKeyCode,
    nativeVirtualKeyCode: virtualKeyCode,
    modifiers: 8
  }
}
export async function measureLensPerformance({
  client,
  focusEditTarget,
  sampleCount,
  kind = 'code'
}) {
  const scenario = LENS_SCENARIOS[kind]
  if (!scenario) throw new Error(`Unsupported Source Lens kind: ${kind}`)
  await installLensLifecycleHelpers(client)
  const samples = []
  for (let index = 0; index < sampleCount; index += 1) {
    console.log(`[electron:lens] lifecycle ${index + 1}/${sampleCount}`)

    await focusEditTarget()
    const cancelOpen = await openSourceLens(client, scenario)
    const resize = await verifySourceLensEdgeResize(client)
    const cancelDraft = await editSourceLens(
      client,
      scenario,
      `lens-cancel-draft-${index + 1}`
    )
    const cancel = await cancelSourceLens(client)

    await focusEditTarget()
    const commitOpen = await openSourceLens(client, scenario)
    const commitDraft = await editSourceLens(
      client,
      scenario,
      `lens-commit-draft-${index + 1}`
    )
    const commit = await commitSourceLens(
      client,
      scenario,
      `lens-commit-${index + 1}`
    )
    const undo = await undoSourceLens(
      client,
      scenario,
      `lens-undo-${index + 1}`
    )

    const sample = {
      cancelOpen,
      resize,
      cancelDraft,
      cancel,
      commitOpen,
      commitDraft,
      commit,
      undo
    }
    assertLensLifecycleSample(sample, index, scenario.committedLength)
    samples.push(sample)
  }
  return { kind, committedLength: scenario.committedLength, samples }
}

export function createLensPerformanceResult({
  fixture,
  browserVersion,
  dimensions,
  measurement,
  traceMetrics = {},
  tracePath,
  environment
}) {
  const kind = measurement.kind ?? 'code'
  const scenario = LENS_SCENARIOS[kind]
  if (!scenario) throw new Error(`Unsupported Source Lens kind: ${kind}`)
  const committedLength = measurement.committedLength ?? scenario.committedLength
  measurement.samples.forEach((sample, index) =>
    assertLensLifecycleSample(sample, index, committedLength))
  const opens = measurement.samples.flatMap(
    (sample) => [sample.cancelOpen, sample.commitOpen]
  )
  const drafts = measurement.samples.flatMap(
    (sample) => [sample.cancelDraft, sample.commitDraft]
  )
  const cancels = measurement.samples.map((sample) => sample.cancel)
  const commits = measurement.samples.map((sample) => sample.commit)
  const undos = measurement.samples.map((sample) => sample.undo)
  const lateStaleSamples = measurement.samples.flatMap((sample) => [
    sample.cancelDraft,
    sample.cancel,
    sample.commitDraft,
    sample.commit,
    sample.undo
  ])

  return {
    schemaVersion: 1,
    suite: 'electron',
    variant:
      `electron-${environment.electronMode}-release-sidecar-` +
      (kind === 'code' ? 'source-lens-lifecycle' : `source-lens-${kind}-lifecycle`),
    lensKind: kind,
    profile: environment.profile,
    environment: `electron-${environment.electronMode}-release-sidecar`,
    browser: browserVersion.product,
    fixture: fixture.id,
    fixtureName: fixture.name,
    mappingKind: fixture.mappingKind,
    samples: environment.sampleCount,
    sourceBytes: fixture.sourceBytes,
    sourceSha256: fixture.sourceSha256,
    ...(tracePath
      ? {
          tracePath: relative(environment.repoRootPath, tracePath)
            .split(sep)
            .join(posix.sep)
        }
      : {}),
    pages: dimensions.pages,
    domElements: dimensions.domElements,
    metrics: {
      lensOpen: durationMetric(opens, 'durationMs'),
      lensDraftPreview: durationMetric(drafts, 'previewMs'),
      lensCancelClose: durationMetric(cancels, 'closeMs'),
      lensCancelFocusReturn: durationMetric(cancels, 'focusReturnMs'),
      lensCancelRestorePreview: durationMetric(cancels, 'previewMs'),
      lensCommitClose: durationMetric(commits, 'closeMs'),
      lensCommitFocusReturn: durationMetric(commits, 'focusReturnMs'),
      lensCommitCanonicalAccept:
        durationMetric(commits, 'finalCanonicalAcceptMs'),
      lensCommitPreview: durationMetric(commits, 'previewMs'),
      lensUndoCanonicalAccept:
        durationMetric(undos, 'finalCanonicalAcceptMs'),
      lensUndoPreview: durationMetric(undos, 'previewMs'),
      lensOpenCanonicalRevisionDelta:
        revisionDeltaMetric(opens),
      lensDraftCanonicalRevisionDelta:
        revisionDeltaMetric(drafts),
      lensCancelCanonicalRevisionDelta:
        revisionDeltaMetric(cancels),
      lensCommitCanonicalRevisionDelta:
        revisionDeltaMetric(commits),
      lensUndoCanonicalRevisionDelta:
        revisionDeltaMetric(undos),
      lensCancelCaretDelta: selectionStartDeltaMetric(cancels),
      lensCommitCaretDelta: selectionStartDeltaMetric(commits),
      lensUndoCaretDelta: selectionStartDeltaMetric(undos),
      lensOpenCompileRequests:
        valueMetric(opens, 'enqueuedCompileRequests', 'count'),
      lensDraftCompileRequests:
        valueMetric(drafts, 'enqueuedCompileRequests', 'count'),
      lensCancelCompileRequests:
        valueMetric(cancels, 'enqueuedCompileRequests', 'count'),
      lensCommitCompileRequests:
        valueMetric(commits, 'enqueuedCompileRequests', 'count'),
      lensUndoCompileRequests:
        valueMetric(undos, 'enqueuedCompileRequests', 'count'),
      lensLateStalePreviewStateEvents:
        valueMetric(lateStaleSamples, 'lateStalePreviewStateEvents', 'count'),
      ...traceMetrics
    }
  }
}

export function formatLensPerformanceSummary(result) {
  const metrics = result.metrics
  return [
    '',
    `${result.fixtureName} (${result.fixture}, ${LENS_SCENARIOS[result.lensKind].label} lifecycle)`,
    `pages=${result.pages}, domElements=${result.domElements}`,
    `open: ${formatDuration(metrics.lensOpen)}`,
    `draft: preview ${formatDuration(metrics.lensDraftPreview)}`,
    'cancel: ' +
      `close ${formatDuration(metrics.lensCancelClose)}; ` +
      `focus ${formatDuration(metrics.lensCancelFocusReturn)}; ` +
      `preview ${formatDuration(metrics.lensCancelRestorePreview)}`,
    'commit: ' +
      `close ${formatDuration(metrics.lensCommitClose)}; ` +
      `canonical ${formatDuration(metrics.lensCommitCanonicalAccept)}; ` +
      `preview ${formatDuration(metrics.lensCommitPreview)}`,
    'undo: ' +
      `canonical ${formatDuration(metrics.lensUndoCanonicalAccept)}; ` +
      `preview ${formatDuration(metrics.lensUndoPreview)}`,
    'correctness: ' +
      `openRevisionDelta=${formatExact(metrics.lensOpenCanonicalRevisionDelta)}, ` +
      `draftRevisionDelta=${formatExact(metrics.lensDraftCanonicalRevisionDelta)}, ` +
      `cancelRevisionDelta=${formatExact(metrics.lensCancelCanonicalRevisionDelta)}, ` +
      `commitRevisionDelta=${formatExact(metrics.lensCommitCanonicalRevisionDelta)}, ` +
      `undoRevisionDelta=${formatExact(metrics.lensUndoCanonicalRevisionDelta)}, ` +
      `undoCaretDelta=${formatExact(metrics.lensUndoCaretDelta)}, ` +
      `lateStalePreviewMax=${metrics.lensLateStalePreviewStateEvents.max}`
  ]
}

function assertLensLifecycleSample(sample, index = 0, committedLength = 3) {
  const label = `Source Lens sample ${index + 1}`
  const verifiedEdges = [...new Set(sample.resize?.verifiedEdges ?? [])].sort()
  if (verifiedEdges.join(',') !== 'east,north,south,west') {
    throw new Error(`${label} did not verify all four Source Lens resize edges`)
  }
  if (
    sample.resize.state.revision !== sample.cancelOpen.finalRevision ||
    sample.resize.state.selectionStart !== sample.cancelOpen.finalSelectionStartOffset ||
    sample.resize.state.selectionEnd !== sample.cancelOpen.finalSelectionEndOffset
  ) {
    throw new Error(`${label} Source Lens resize changed canonical editor state`)
  }
  for (const [phase, open] of [
    ['cancel open', sample.cancelOpen],
    ['commit open', sample.commitOpen]
  ]) {
    if (open.finalRevision !== open.baseRevision) {
      throw new Error(`${label} ${phase} advanced canonical revision`)
    }
    if (
      open.finalSelectionStartOffset !== open.baseSelectionStartOffset ||
      open.finalSelectionEndOffset !== open.baseSelectionEndOffset
    ) {
      throw new Error(`${label} ${phase} moved the canonical selection`)
    }
    if (!open.measured || !open.ownedFocus) {
      throw new Error(`${label} ${phase} did not reach measured Monaco focus`)
    }
    if (
      open.enqueuedCompileRequests !== undefined &&
      open.enqueuedCompileRequests !== 0
    ) {
      throw new Error(`${label} ${phase} unexpectedly compiled`)
    }
  }

  for (const [phase, draft] of [
    ['cancel draft', sample.cancelDraft],
    ['commit draft', sample.commitDraft]
  ]) {
    if (draft.finalRevision !== draft.baseRevision) {
      throw new Error(`${label} ${phase} preview advanced canonical revision`)
    }
    assertCompileRequestCount(draft, 1, label, phase)
  }

  if (sample.cancel.finalRevision !== sample.cancel.baseRevision) {
    throw new Error(`${label} cancel advanced canonical revision`)
  }
  if (
    sample.cancel.finalSelectionStartOffset !==
      sample.cancel.baseSelectionStartOffset ||
    sample.cancel.finalSelectionEndOffset !==
      sample.cancel.baseSelectionEndOffset
  ) {
    throw new Error(`${label} cancel did not restore the original caret`)
  }
  assertCompileRequestCount(sample.cancel, 1, label, 'cancel')

  assertRevisionDelta(sample.commit, 1, label, 'commit')
  assertSelectionStartDelta(
    sample.commit,
    committedLength,
    label,
    'commit'
  )
  assertCompileRequestCount(sample.commit, 1, label, 'commit')
  assertRevisionDelta(sample.undo, 1, label, 'undo')
  assertSelectionStartDelta(
    sample.undo,
    -committedLength,
    label,
    'undo'
  )
  assertCompileRequestCount(sample.undo, 1, label, 'undo')

  if (
    sample.undo.finalSelectionStartOffset !==
      sample.commitOpen.baseSelectionStartOffset ||
    sample.undo.finalSelectionEndOffset !==
      sample.commitOpen.baseSelectionEndOffset
  ) {
    throw new Error(`${label} undo did not restore the original caret`)
  }

  const lateStaleMaximum = Math.max(
    sample.cancelDraft.lateStalePreviewStateEvents,
    sample.cancel.lateStalePreviewStateEvents,
    sample.commitDraft.lateStalePreviewStateEvents,
    sample.commit.lateStalePreviewStateEvents,
    sample.undo.lateStalePreviewStateEvents
  )
  if (lateStaleMaximum !== 0) {
    throw new Error(`${label} published a late stale preview`)
  }
}

async function openSourceLens(client, scenario) {
  await beginLensOpenObservation(client, scenario.trigger.key)
  await dispatchLensTrigger(client, scenario.trigger)
  await waitForCdpValue(
    client,
    `window.__tylinaBenchmark.lensLifecycle?.readyAt > 0`,
    {
      timeoutMs: 5_000,
      description: 'the measured Source Lens with Monaco focus'
    }
  )
  const result = await evaluateCdp(client, `(() => {
    const state = window.__tylinaBenchmark
    const timing = state.lensLifecycle
    const latest = state.lastEvent?.detail
    const lens = document.querySelector('[data-testid="source-lens"]')
    const editor = document.querySelector(
      '[data-testid="source-lens-monaco-editor"]'
    )
    return {
      durationMs: timing.readyAt - timing.startedAt,
      baseRevision: timing.baseRevision,
      finalRevision: latest?.sourceRevision ?? null,
      baseSelectionStartOffset: timing.baseSelectionStartOffset,
      baseSelectionEndOffset: timing.baseSelectionEndOffset,
      finalSelectionStartOffset:
        latest?.selectedSourceRange?.start.offset ?? null,
      finalSelectionEndOffset:
        latest?.selectedSourceRange?.end.offset ?? null,
      measured: lens?.dataset.sourceLensMeasured === 'true',
      ownedFocus: Boolean(
        editor && editor.contains(document.activeElement)
      ),
      enqueuedCompileRequests: (
        window.__tylinaEditorCompileRequestSamples ?? []
      ).filter((sample) => sample.disposition === 'enqueue').length
    }
  })()`)
  assertLensLifecycleSampleOpen(result)
  return result
}

async function editSourceLens(client, scenario, traceLabel) {
  const result = await measureSourceDraft(
    client,
    () => client.send('Input.insertText', { text: scenario.draftInsertion }),
    {
      expectedCaretDelta: 0,
      traceLabel,
      requireFeedback: false
    }
  )
  await waitForCdpValue(
    client,
    `(() => {
      const button = document.querySelector(
        '[data-testid="source-lens-commit"]'
      )
      return button instanceof HTMLButtonElement && !button.disabled
    })()`,
    {
      timeoutMs: 3_000,
      description: 'the successful Source Lens draft commit state'
    }
  )
  return {
    ...result,
    enqueuedCompileRequests: assertSingleCompileRequest(
      result.compileRequestSamples,
      'source-lens',
      'Source Lens draft'
    )
  }
}

async function cancelSourceLens(client) {
  await beginLensCancelObservation(client)
  await waitForLensClose(client, 'cancel')
  await waitForCdpValue(
    client,
    `(() => {
      const state = window.__tylinaBenchmark
      const timing = state.lensLifecycle
      return state.events.some(({ detail }) =>
        detail.sourceRevision === timing.baseRevision &&
        detail.previewSourceRevision === timing.baseRevision &&
        detail.previewRenderGeneration > timing.baseGeneration &&
        detail.compileStatus === 'success'
      )
    })()`,
    {
      timeoutMs: 15_000,
      description: 'the canonical preview after Source Lens cancel'
    }
  )
  await delay(25)
  const result = await collectLensCancelResult(client)
  assertLensCancelResult(result)
  return result
}

async function commitSourceLens(client, scenario, traceLabel) {
  const result = await measureSourceEdit(
    client,
    () => clickLensActionWithCloseObservation(client, 'commit'),
    {
      expectedCaretDelta: scenario.committedLength,
      expectedRevisionDelta: 1,
      traceLabel
    }
  )
  await waitForLensClose(client, 'commit')
  const timing = await readLensCloseTiming(client)
  return {
    ...result,
    closeMs: timing.removedAt - timing.startedAt,
    focusReturnMs: timing.focusAt - timing.startedAt,
    enqueuedCompileRequests: assertSingleCompileRequest(
      result.compileRequestSamples,
      'canonical',
      'Source Lens commit'
    )
  }
}

async function undoSourceLens(client, scenario, traceLabel) {
  const result = await measureSourceEdit(
    client,
    () => dispatchKey(client, UNDO_KEY),
    {
      expectedCaretDelta: -scenario.committedLength,
      expectedRevisionDelta: 1,
      traceLabel
    }
  )
  return {
    ...result,
    enqueuedCompileRequests: assertSingleCompileRequest(
      result.compileRequestSamples,
      'canonical',
      'Source Lens undo'
    )
  }
}

async function beginLensOpenObservation(client, triggerKey) {
  await evaluateCdp(client, `(() => {
    const state = window.__tylinaBenchmark
    const latest = state.lastEvent?.detail
    if (!latest || latest.compileStatus !== 'success') {
      throw new Error('Source Lens benchmark requires a successful preview')
    }
    if (
      latest.selectedSourceRange?.start.offset !==
        latest.selectedSourceRange?.end.offset
    ) {
      throw new Error('Source Lens benchmark requires a collapsed caret')
    }
    if (document.querySelector('[data-testid="source-lens"]')) {
      throw new Error('Source Lens was already open')
    }
    window.__tylinaClearLensLifecycleWatcher()
    if (window.__tylinaEditorCompileRequestSamples) {
      window.__tylinaEditorCompileRequestSamples.length = 0
    }
    state.lensLifecycle = {
      kind: 'open',
      startedAt: 0,
      readyAt: 0,
      baseRevision: latest.sourceRevision,
      baseSelectionStartOffset:
        latest.selectedSourceRange.start.offset,
      baseSelectionEndOffset:
        latest.selectedSourceRange.end.offset
    }
    const timing = state.lensLifecycle
    const keyListener = (event) => {
      if (event.key !== ${JSON.stringify(triggerKey)} || timing.startedAt > 0) return
      timing.startedAt = performance.now()
      document.removeEventListener('keydown', keyListener, true)
    }
    document.addEventListener('keydown', keyListener, true)
    let frame = 0
    const check = () => {
      const lens = document.querySelector('[data-testid="source-lens"]')
      const editor = document.querySelector(
        '[data-testid="source-lens-monaco-editor"]'
      )
      if (
        timing.startedAt > 0 &&
        lens?.dataset.sourceLensMeasured === 'true' &&
        editor?.contains(document.activeElement)
      ) {
        timing.readyAt = performance.now()
        cleanup()
        return
      }
      frame = requestAnimationFrame(check)
    }
    const cleanup = () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('keydown', keyListener, true)
      if (window.__tylinaLensLifecycleCleanup === cleanup) {
        window.__tylinaLensLifecycleCleanup = null
      }
    }
    window.__tylinaLensLifecycleCleanup = cleanup
    frame = requestAnimationFrame(check)
  })()`)
}

async function beginLensCancelObservation(client) {
  await evaluateCdp(client, `(() => {
    const state = window.__tylinaBenchmark
    const latest = state.lastEvent?.detail
    const button = document.querySelector(
      '[data-testid="source-lens-cancel"]'
    )
    if (!latest || !(button instanceof HTMLButtonElement)) {
      throw new Error('Cannot begin Source Lens cancel measurement')
    }
    state.events.length = 0
    state.mutations.length = 0
    if (window.__tylinaEditorCompileRequestSamples) {
      window.__tylinaEditorCompileRequestSamples.length = 0
    }
    state.lensLifecycle = {
      kind: 'cancel',
      startedAt: performance.now(),
      removedAt: 0,
      focusAt: 0,
      baseRevision: latest.sourceRevision,
      baseGeneration: latest.previewRenderGeneration,
      baseSelectionStartOffset:
        latest.selectedSourceRange?.start.offset ?? null,
      baseSelectionEndOffset:
        latest.selectedSourceRange?.end.offset ?? null
    }
    window.__tylinaInstallLensCloseWatcher()
    performance.mark('tylina:lens:cancel:action:start')
    button.click()
  })()`)
}

function clickLensActionWithCloseObservation(client, action) {
  return evaluateCdp(client, `(() => {
    const state = window.__tylinaBenchmark
    const button = document.querySelector(
      '[data-testid="source-lens-${action}"]'
    )
    if (!(button instanceof HTMLButtonElement) || button.disabled) {
      throw new Error('Cannot begin Source Lens ${action} measurement')
    }
    state.lensLifecycle = {
      kind: ${JSON.stringify(action)},
      startedAt: performance.now(),
      removedAt: 0,
      focusAt: 0
    }
    window.__tylinaInstallLensCloseWatcher()
    performance.mark('tylina:lens:${action}:action:start')
    button.click()
  })()`)
}

async function waitForLensClose(client, action) {
  await waitForCdpValue(
    client,
    `(() => {
      const timing = window.__tylinaBenchmark.lensLifecycle
      return timing?.kind === ${JSON.stringify(action)} &&
        timing.removedAt > 0 &&
        timing.focusAt > 0
    })()`,
    {
      timeoutMs: 5_000,
      description: `Source Lens ${action} removal and Document focus return`
    }
  )
}

function readLensCloseTiming(client) {
  return evaluateCdp(client, `(() => ({
    ...window.__tylinaBenchmark.lensLifecycle
  }))()`)
}

function installLensLifecycleHelpers(client) {
  return evaluateCdp(client, `(() => {
    window.__tylinaClearLensLifecycleWatcher = () => {
      window.__tylinaLensLifecycleCleanup?.()
      window.__tylinaLensLifecycleCleanup = null
    }
    window.__tylinaInstallLensCloseWatcher = () => {
      window.__tylinaClearLensLifecycleWatcher()
      const timing = window.__tylinaBenchmark.lensLifecycle
      let frame = 0
      const check = () => {
        const lens = document.querySelector('[data-testid="source-lens"]')
        if (!lens && timing.removedAt === 0) {
          timing.removedAt = performance.now()
          performance.mark(
            \`tylina:lens:\${timing.kind}:stage:removed\`
          )
        }
        const bridge = document.querySelector(
          '[data-testid="document-input-bridge"]'
        )
        if (
          timing.removedAt > 0 &&
          bridge instanceof HTMLTextAreaElement &&
          document.activeElement === bridge
        ) {
          timing.focusAt = performance.now()
          performance.mark(
            \`tylina:lens:\${timing.kind}:stage:focus-return\`
          )
          cleanup()
          return
        }
        frame = requestAnimationFrame(check)
      }
      const cleanup = () => {
        cancelAnimationFrame(frame)
        if (window.__tylinaLensLifecycleCleanup === cleanup) {
          window.__tylinaLensLifecycleCleanup = null
        }
      }
      window.__tylinaLensLifecycleCleanup = cleanup
      frame = requestAnimationFrame(check)
    }
    return true
  })()`)
}

function collectLensCancelResult(client) {
  return evaluateCdp(client, `(() => {
    const state = window.__tylinaBenchmark
    const timing = state.lensLifecycle
    const relevant = state.events.filter(({ detail }) =>
      detail.sourceRevision === timing.baseRevision &&
      detail.previewRenderGeneration > timing.baseGeneration
    )
    const preview = relevant.find(({ detail }) =>
      detail.previewSourceRevision === timing.baseRevision &&
      detail.compileStatus === 'success'
    )
    if (!preview) {
      throw new Error('Source Lens cancel did not restore canonical preview')
    }
    const previewIndex = state.events.indexOf(preview)
    const lateStalePreviewStateEvents = state.events
      .slice(previewIndex + 1)
      .filter(({ detail }) =>
        detail.compileStatus === 'success' &&
        detail.previewKind === 'typst' &&
        (
          detail.previewSourceRevision !== timing.baseRevision ||
          detail.previewRenderGeneration <= timing.baseGeneration
        )
      ).length
    const latest = state.lastEvent?.detail
    return {
      baseRevision: timing.baseRevision,
      finalRevision: latest?.sourceRevision ?? null,
      baseSelectionStartOffset: timing.baseSelectionStartOffset,
      baseSelectionEndOffset: timing.baseSelectionEndOffset,
      finalSelectionStartOffset:
        preview.detail.selectedSourceRange?.start.offset ?? null,
      finalSelectionEndOffset:
        preview.detail.selectedSourceRange?.end.offset ?? null,
      closeMs: timing.removedAt - timing.startedAt,
      focusReturnMs: timing.focusAt - timing.startedAt,
      previewMs: preview.t - timing.startedAt,
      lateStalePreviewStateEvents,
      enqueuedCompileRequests: (
        window.__tylinaEditorCompileRequestSamples ?? []
      ).filter((sample) => sample.disposition === 'enqueue').length,
      compileRequestSamples:
        window.__tylinaEditorCompileRequestSamples ?? []
    }
  })()`)
}

async function dispatchLensTrigger(client, trigger) {
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    ...trigger
  })
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: trigger.key,
    code: trigger.code,
    windowsVirtualKeyCode: trigger.windowsVirtualKeyCode,
    nativeVirtualKeyCode: trigger.nativeVirtualKeyCode,
    modifiers: trigger.modifiers
  })
}

function assertLensLifecycleSampleOpen(result) {
  if (
    !Number.isFinite(result.durationMs) ||
    result.durationMs < 0 ||
    result.finalRevision !== result.baseRevision ||
    result.finalSelectionStartOffset !== result.baseSelectionStartOffset ||
    result.finalSelectionEndOffset !== result.baseSelectionEndOffset ||
    !result.measured ||
    !result.ownedFocus ||
    result.enqueuedCompileRequests !== 0
  ) {
    throw new Error(
      `Unexpected Source Lens open transition: ${JSON.stringify(result)}`
    )
  }
}

function assertLensCancelResult(result) {
  if (
    result.finalRevision !== result.baseRevision ||
    result.finalSelectionStartOffset !== result.baseSelectionStartOffset ||
    result.finalSelectionEndOffset !== result.baseSelectionEndOffset ||
    result.lateStalePreviewStateEvents !== 0
  ) {
    throw new Error(
      `Unexpected Source Lens cancel transition: ${JSON.stringify(result)}`
    )
  }
  assertSingleCompileRequest(
    result.compileRequestSamples,
    'canonical',
    'Source Lens cancel'
  )
}

function assertSingleCompileRequest(samples, variant, label) {
  const enqueued = (samples ?? []).filter(
    (sample) => sample.disposition === 'enqueue'
  )
  if (enqueued.length !== 1 || enqueued[0].variant !== variant) {
    throw new Error(
      `${label} expected one ${variant} compile request; observed ` +
      JSON.stringify(enqueued)
    )
  }
  return enqueued.length
}

function assertCompileRequestCount(sample, expected, label, phase) {
  if (
    sample.enqueuedCompileRequests !== undefined &&
    sample.enqueuedCompileRequests !== expected
  ) {
    throw new Error(
      `${label} ${phase} issued ${sample.enqueuedCompileRequests} compile ` +
      `requests; expected ${expected}`
    )
  }
}

function assertRevisionDelta(sample, expected, label, phase) {
  if (sample.finalRevision - sample.baseRevision !== expected) {
    throw new Error(
      `${label} ${phase} revision delta was ` +
      `${sample.finalRevision - sample.baseRevision}; expected ${expected}`
    )
  }
}

function assertSelectionStartDelta(sample, expected, label, phase) {
  if (
    sample.finalSelectionStartOffset -
      sample.baseSelectionStartOffset !== expected
  ) {
    throw new Error(
      `${label} ${phase} caret delta was ` +
      `${sample.finalSelectionStartOffset -
        sample.baseSelectionStartOffset}; expected ${expected}`
    )
  }
}

function durationMetric(samples, field) {
  return createDurationSummary(samples.map((sample) => sample[field]))
}

function valueMetric(samples, field, unit) {
  return createValueSummary(samples.map((sample) => sample[field] ?? 0), unit)
}

function revisionDeltaMetric(samples) {
  return createValueSummary(
    samples.map((sample) => sample.finalRevision - sample.baseRevision),
    'count'
  )
}

function selectionStartDeltaMetric(samples) {
  return createValueSummary(
    samples.map(
      (sample) =>
        sample.finalSelectionStartOffset -
        sample.baseSelectionStartOffset
    ),
    'utf16-code-units'
  )
}

function formatDuration(summary) {
  return `p50=${summary.p50.toFixed(1)}ms, p95=${summary.p95.toFixed(1)}ms`
}

function formatExact(summary) {
  return summary.min === summary.max
    ? String(summary.min)
    : `${summary.min}..${summary.max}`
}
