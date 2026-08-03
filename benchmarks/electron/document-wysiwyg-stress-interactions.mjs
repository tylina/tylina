import { readFile } from 'node:fs/promises'

import {
  delay,
  evaluateCdp,
  waitForCdpValue
} from './cdp-client.mjs'
import { selectDocumentSourceRange } from './document-copy-interactions.mjs'
import {
  focusFixtureEditTarget,
  resolveFixtureEditTargetPoint
} from './edit-target.mjs'
import { dispatchKey, dispatchPrintableKey } from './source-interactions.mjs'
import { dispatchDocumentPaste } from './text-input-scenarios.mjs'

const PRIMARY_MODIFIER = process.platform === 'darwin' ? 4 : 2
const SHIFT_MODIFIER = 8
const STRESS_INPUT_TEXT = 'x'
const STRESS_IME_TEXT = '中'
const STRESS_PREAMBLE_TEXT = '\n#let stress-added = [ok]'
const STRESS_LENS_DRAFT = '[]'

const KEY_DESCRIPTORS = Object.freeze({
  ArrowLeft: key('ArrowLeft', 37),
  ArrowUp: key('ArrowUp', 38),
  ArrowRight: key('ArrowRight', 39),
  ArrowDown: key('ArrowDown', 40),
  Backspace: key('Backspace', 8),
  Delete: key('Delete', 46),
  Enter: key('Enter', 13),
  undo: key('z', 90, { code: 'KeyZ', modifiers: PRIMARY_MODIFIER }),
  redo: process.platform === 'darwin'
    ? key('z', 90, {
        code: 'KeyZ',
        modifiers: PRIMARY_MODIFIER | SHIFT_MODIFIER
      })
    : key('y', 89, { code: 'KeyY', modifiers: PRIMARY_MODIFIER }),
})

export async function installDocumentStressLedger(client) {
  await evaluateCdp(client, `(() => {
    const state = {
      events: [],
      errors: [],
      installedAt: performance.now()
    }
    window.__tylinaDocumentStress = state
    window.addEventListener('tylina:rendered', (event) => {
      const detail = event.detail
      state.events.push({
        sequence: state.events.length + 1,
        observedAt: performance.now(),
        sourceRevision: detail.sourceRevision,
        renderGeneration: detail.renderGeneration,
        previewSourceRevision: detail.previewSourceRevision,
        previewRenderGeneration: detail.previewRenderGeneration,
        compileStatus: detail.compileStatus,
        compileError: detail.compileError ?? null,
        compileInputVariant: detail.compileInputVariant,
        activeMode: detail.activeMode,
        activeEditingSurface: detail.activeEditingSurface,
        selectedRange: detail.selectedSourceRange
          ? [
              detail.selectedSourceRange.start.offset,
              detail.selectedSourceRange.end.offset
            ]
          : null,
        renderedPositions: detail.selectedRenderedPositions.length,
        renderedSelectionBoxes:
          detail.selectedRenderedSelectionBoxes.length
      })
    })
    const recordError = (type, value) => {
      state.errors.push({
        type,
        message: value instanceof Error ? value.message : String(value),
        stack: value instanceof Error ? value.stack ?? null : null
      })
    }
    window.addEventListener('error', (event) => {
      recordError('error', event.error ?? event.message)
    })
    window.addEventListener('unhandledrejection', (event) => {
      recordError('unhandledrejection', event.reason)
    })
    return true
  })()`)
}

export async function executeDocumentStressStep({
  client,
  step,
  mode,
  workspaceRootPath,
  mainFilePath,
  clipboardState
}) {
  if (step.kind === 'click') {
    return runNonCanonicalStep({
      client,
      step,
      mode,
      mainFilePath,
      dispatch: async (source) => focusMarker(client, {
        source,
        marker: step.marker,
        workspaceRootPath,
        mainFilePath
      }),
      expectedFeedback: 'caret'
    })
  }

  if (step.kind === 'double-click') {
    const source = await readFile(mainFilePath, 'utf8')
    const point = await resolveCurrentMarkerPoint({
      client,
      step,
      workspaceRootPath,
      mainFilePath,
      source
    })
    return runNonCanonicalStep({
      client,
      step,
      mode,
      mainFilePath,
      source,
      dispatch: () => dispatchDoubleClick(client, point),
      expectedFeedback: 'selection'
    })
  }

  if (step.kind === 'arrow') {
    await focusCurrentMarker({
      client,
      step,
      workspaceRootPath,
      mainFilePath
    })
    return runNonCanonicalStep({
      client,
      step,
      mode,
      mainFilePath,
      dispatch: () => dispatchKey(client, KEY_DESCRIPTORS[step.key]),
      expectedFeedback: 'document'
    })
  }

  if (step.kind === 'selection') {
    const source = await readFile(mainFilePath, 'utf8')
    const markerOffset = uniqueMarkerOffset(source, step.marker)
    return runNonCanonicalStep({
      client,
      step,
      mode,
      mainFilePath,
      source,
      dispatch: () => selectDocumentSourceRange(client, {
        startOffset: markerOffset + 1,
        endOffset: markerOffset + Math.min(step.marker.length, 12),
        workspaceRootPath,
        mainFilePath,
        source
      }),
      expectedFeedback: 'selection'
    })
  }

  if (step.kind === 'clipboard-copy') {
    const result = await copyDocumentSelection({
      client,
      step,
      mode,
      workspaceRootPath,
      mainFilePath
    })
    clipboardState.text = result.clipboardText
    return result
  }

  if (step.action === 'ime') {
    await focusCurrentMarker({
      client,
      step,
      workspaceRootPath,
      mainFilePath
    })
    return runImeTransaction({ client, step, mode, mainFilePath })
  }

  if (step.action === 'lens') {
    await focusCurrentMarker({
      client,
      step,
      workspaceRootPath,
      mainFilePath
    })
    return runLensTransaction({ client, step, mode, mainFilePath })
  }

  if (step.action === 'preamble') {
    await focusCurrentMarker({
      client,
      step,
      workspaceRootPath,
      mainFilePath
    })
    return runPreambleTransaction({ client, step, mode, mainFilePath })
  }

  await focusCurrentMarker({
    client,
    step,
    workspaceRootPath,
    mainFilePath
  })
  return runCanonicalTransaction({
    client,
    step,
    mode,
    mainFilePath,
    dispatch: () => dispatchCanonicalAction(client, step.action, clipboardState)
  })
}

export async function readDocumentStressDiagnostic(client) {
  return evaluateCdp(client, `(() => {
    const state = window.__tylinaDocumentStress
    const latest = state?.events.at(-1) ?? null
    const visible = (selector) => [...document.querySelectorAll(selector)]
      .some((element) => {
        const rect = element.getBoundingClientRect()
        const style = getComputedStyle(element)
        const paintedWidth = rect.width > 0 || (
          element.matches('[data-testid="source-caret"]') &&
          [...element.children].some((child) =>
            child.getBoundingClientRect().width > 0
          )
        )
        return paintedWidth && rect.height > 0 &&
          rect.right >= 0 && rect.left <= window.innerWidth &&
          rect.bottom >= 0 && rect.top <= window.innerHeight &&
          style.visibility !== 'hidden' && style.display !== 'none'
      })
    const active = document.activeElement
    return {
      latest,
      eventCount: state?.events.length ?? 0,
      revisionOrderViolation: findRevisionOrderViolation(state?.events ?? []),
      errors: [
        ...(state?.errors ?? []),
        ...(window.__tylinaBenchmark?.errors ?? [])
      ],
      dom: {
        rootClass: document.querySelector('[data-testid="tylina-root"]')
          ?.className ?? null,
        splitVisible: Boolean(document.querySelector('.splitSurface')),
        sourcePaneVisible: Boolean(document.querySelector(
          '.splitSurface .sourcePaneShell'
        )),
        caretVisible: visible('[data-testid="source-caret"]'),
        selectionVisible: visible('[data-testid="source-selection-box"]'),
        lensVisible: visible('[data-testid="source-lens"]'),
        preambleVisible: visible('[data-testid="document-preamble-area"]'),
        activeTag: active?.tagName ?? null,
        activeTestId: active?.getAttribute?.('data-testid') ?? null,
        activeInLens: Boolean(active?.closest?.('[data-testid="source-lens"]')),
        activeInPreamble: Boolean(active?.closest?.(
          '[data-testid="document-preamble-area"]'
        ))
      }
    }

    function findRevisionOrderViolation(events) {
      for (let index = 1; index < events.length; index += 1) {
        if (events[index].sourceRevision < events[index - 1].sourceRevision) {
          return {
            index,
            previous: events[index - 1],
            current: events[index]
          }
        }
      }
      return null
    }
  })()`)
}

async function runNonCanonicalStep({
  client,
  step,
  mode,
  mainFilePath,
  source,
  dispatch,
  expectedFeedback
}) {
  const beforeSource = source ?? await readFile(mainFilePath, 'utf8')
  const before = await readLatestStressState(client)
  await dispatch(beforeSource)
  const state = await waitForStableFeedback(client, {
    mode,
    minimumSequence: before.eventCount + 1,
    exactRevision: before.sourceRevision,
    expectedFeedback
  })
  const afterSource = await readFile(mainFilePath, 'utf8')
  if (afterSource !== beforeSource) {
    throw new Error(`${step.id} changed canonical source without an edit intent`)
  }
  return stepResult(step, {
    revisionBefore: before.sourceRevision,
    revisionAfter: state.sourceRevision,
    undoRevision: null,
    redoRevision: null
  })
}

async function runCanonicalTransaction({
  client,
  step,
  mode,
  mainFilePath,
  dispatch,
  beforeSource,
  beforeState
}) {
  const originalSource = beforeSource ?? await readFile(mainFilePath, 'utf8')
  const originalState = beforeState ?? await readLatestStressState(client)
  await dispatch()
  const appliedState = await waitForCanonicalSettle(client, {
    mode,
    minimumSequence: originalState.eventCount + 1,
    minimumRevision: originalState.sourceRevision + 1,
    expectedFeedback: 'document'
  })
  const appliedSource = await waitForPersistedSource(
    mainFilePath,
    (source) => source !== originalSource,
    `${step.id} canonical source`
  )
  if (appliedSource === originalSource) {
    throw new Error(`${step.id} did not change canonical source`)
  }

  await dispatchKey(client, KEY_DESCRIPTORS.undo)
  const undoneState = await waitForCanonicalSettle(client, {
    mode,
    minimumSequence: appliedState.eventCount + 1,
    minimumRevision: appliedState.sourceRevision + 1,
    expectedFeedback: 'document'
  })
  await waitForPersistedSource(
    mainFilePath,
    (source) => source === originalSource,
    `${step.id} one-step Undo`
  )

  await dispatchKey(client, KEY_DESCRIPTORS.redo)
  const redoneState = await waitForCanonicalSettle(client, {
    mode,
    minimumSequence: undoneState.eventCount + 1,
    minimumRevision: undoneState.sourceRevision + 1,
    expectedFeedback: 'document'
  })
  await waitForPersistedSource(
    mainFilePath,
    (source) => source === appliedSource,
    `${step.id} Redo`
  )

  return stepResult(step, {
    revisionBefore: originalState.sourceRevision,
    revisionAfter: appliedState.sourceRevision,
    undoRevision: undoneState.sourceRevision,
    redoRevision: redoneState.sourceRevision
  })
}

async function runImeTransaction({ client, step, mode, mainFilePath }) {
  const beforeSource = await readFile(mainFilePath, 'utf8')
  const before = await readLatestStressState(client)
  await client.send('Input.imeSetComposition', {
    text: STRESS_IME_TEXT,
    selectionStart: STRESS_IME_TEXT.length,
    selectionEnd: STRESS_IME_TEXT.length
  })
  await waitForStableFeedback(client, {
    mode,
    minimumSequence: before.eventCount + 1,
    exactRevision: before.sourceRevision,
    expectedFeedback: 'document',
    requireDraftPreview: true
  })
  if (await readFile(mainFilePath, 'utf8') !== beforeSource) {
    throw new Error('IME preedit entered canonical source')
  }
  return runCanonicalTransaction({
    client,
    step,
    mode,
    mainFilePath,
    beforeSource,
    beforeState: before,
    dispatch: async () => {
      await client.send('Input.insertText', { text: STRESS_IME_TEXT })
      await waitForCdpValue(
        client,
        `document.querySelector('[data-testid="document-input-bridge"]')
          ?.dataset.composing !== 'true'`,
        { timeoutMs: 3_000, description: 'the completed IME session' }
      )
    }
  })
}

async function runLensTransaction({ client, step, mode, mainFilePath }) {
  const beforeSource = await readFile(mainFilePath, 'utf8')
  const before = await readLatestStressState(client)
  await dispatchCodeTrigger(client)
  await waitForOwnedDraftSurface(client, 'lens')
  await assertDraftSurfaceState(client, {
    mode,
    exactRevision: before.sourceRevision,
    expectedFeedback: 'lens'
  })

  await client.send('Input.insertText', { text: STRESS_LENS_DRAFT })
  await waitForStableFeedback(client, {
    mode,
    minimumSequence: before.eventCount + 1,
    exactRevision: before.sourceRevision,
    expectedFeedback: 'lens',
    requireDraftPreview: true
  })
  if (await readFile(mainFilePath, 'utf8') !== beforeSource) {
    throw new Error('Source Lens draft entered canonical source')
  }

  return runCanonicalTransaction({
    client,
    step,
    mode,
    mainFilePath,
    beforeSource,
    beforeState: before,
    dispatch: () => evaluateCdp(client, `(() => {
      const button = document.querySelector('[data-testid="source-lens-commit"]')
      if (!(button instanceof HTMLButtonElement) || button.disabled) {
        throw new Error('Source Lens draft is not committable')
      }
      button.click()
      return true
    })()`)
  })
}

async function runPreambleTransaction({ client, step, mode, mainFilePath }) {
  const beforeSource = await readFile(mainFilePath, 'utf8')
  const before = await readLatestStressState(client)
  await dispatchKey(client, KEY_DESCRIPTORS.ArrowUp)
  await waitForOwnedDraftSurface(client, 'preamble')
  await assertDraftSurfaceState(client, {
    mode,
    exactRevision: before.sourceRevision,
    expectedFeedback: 'preamble'
  })

  await client.send('Input.insertText', { text: STRESS_PREAMBLE_TEXT })
  await waitForStableFeedback(client, {
    mode,
    minimumSequence: before.eventCount + 1,
    exactRevision: before.sourceRevision,
    expectedFeedback: 'preamble',
    requireDraftPreview: true
  })
  if (await readFile(mainFilePath, 'utf8') !== beforeSource) {
    throw new Error('Preamble draft entered canonical source')
  }

  return runCanonicalTransaction({
    client,
    step,
    mode,
    mainFilePath,
    beforeSource,
    beforeState: before,
    dispatch: () => dispatchKey(client, KEY_DESCRIPTORS.ArrowDown)
  })
}

async function copyDocumentSelection({
  client,
  step,
  mode,
  workspaceRootPath,
  mainFilePath
}) {
  const source = await readFile(mainFilePath, 'utf8')
  const markerOffset = uniqueMarkerOffset(source, step.marker)
  const selectedStart = markerOffset + 1
  const selectedEnd = markerOffset + Math.min(step.marker.length, 14)
  const clipboardText = source.slice(selectedStart, selectedEnd)
  const before = await readLatestStressState(client)
  await selectDocumentSourceRange(client, {
    startOffset: selectedStart,
    endOffset: selectedEnd,
    workspaceRootPath,
    mainFilePath,
    source
  })
  const copied = await evaluateCdp(client, 'document.execCommand("copy")')
  if (!copied) throw new Error('Document copy command was not handled')
  await waitForCdpValue(
    client,
    `(async () => {
      const payload = await window.tylina?.contentImport?.readClipboard?.()
      return payload?.typstSource === ${JSON.stringify(clipboardText)}
        ? true
        : null
    })()`,
    { timeoutMs: 3_000, description: 'the source-aware clipboard payload' }
  )
  await dismissCopyPicker(client)
  const state = await waitForStableFeedback(client, {
    mode,
    minimumSequence: before.eventCount + 1,
    exactRevision: before.sourceRevision,
    expectedFeedback: 'selection'
  })
  if (await readFile(mainFilePath, 'utf8') !== source) {
    throw new Error('Document copy changed canonical source')
  }
  return {
    ...stepResult(step, {
      revisionBefore: before.sourceRevision,
      revisionAfter: state.sourceRevision,
      undoRevision: null,
      redoRevision: null
    }),
    clipboardText
  }
}

async function dispatchCanonicalAction(client, action, clipboardState) {
  if (action === 'input') {
    await dispatchPrintableKey(client, STRESS_INPUT_TEXT)
    return
  }
  if (action === 'paste') {
    if (!clipboardState.text) {
      throw new Error('Clipboard paste has no preceding copied source')
    }
    await dispatchDocumentPaste(client, clipboardState.text, {
      typstSource: clipboardState.text
    })
    return
  }
  const descriptor = {
    backspace: KEY_DESCRIPTORS.Backspace,
    delete: KEY_DESCRIPTORS.Delete,
    enter: KEY_DESCRIPTORS.Enter
  }[action]
  if (!descriptor) throw new Error(`Unsupported canonical action: ${action}`)
  await dispatchKey(client, descriptor)
}

async function focusCurrentMarker({
  client,
  step,
  workspaceRootPath,
  mainFilePath
}) {
  const source = await readFile(mainFilePath, 'utf8')
  return focusMarker(client, {
    source,
    marker: step.marker,
    workspaceRootPath,
    mainFilePath
  })
}

async function focusMarker(client, {
  source,
  marker,
  workspaceRootPath,
  mainFilePath
}) {
  const markerOffset = uniqueMarkerOffset(source, marker)
  return focusFixtureEditTarget(client, {
    markerOffset,
    markerLength: marker.length,
    workspaceRootPath,
    mainFilePath,
    source
  })
}

function resolveCurrentMarkerPoint({
  client,
  step,
  workspaceRootPath,
  mainFilePath,
  source
}) {
  const markerOffset = uniqueMarkerOffset(source, step.marker)
  return resolveFixtureEditTargetPoint(client, {
    markerOffset,
    markerLength: step.marker.length,
    workspaceRootPath,
    mainFilePath,
    source
  })
}

async function dispatchDoubleClick(client, point) {
  for (const clickCount of [1, 2]) {
    for (const type of ['mousePressed', 'mouseReleased']) {
      await client.send('Input.dispatchMouseEvent', {
        type,
        x: point.x,
        y: point.y,
        button: 'left',
        buttons: type === 'mousePressed' ? 1 : 0,
        clickCount
      })
    }
    if (clickCount === 1) {
      await delay(120)
    }
  }
}

async function dispatchCodeTrigger(client) {
  const request = {
    key: '#',
    code: 'Digit3',
    windowsVirtualKeyCode: 51,
    nativeVirtualKeyCode: 51,
    modifiers: SHIFT_MODIFIER
  }
  await client.send('Input.dispatchKeyEvent', {
    ...request,
    type: 'keyDown',
    text: '#',
    unmodifiedText: '3'
  })
  await client.send('Input.dispatchKeyEvent', { ...request, type: 'keyUp' })
}

function waitForOwnedDraftSurface(client, surface) {
  const selector = surface === 'lens'
    ? '[data-testid="source-lens"]'
    : '[data-testid="document-preamble-area"]'
  return waitForCdpValue(
    client,
    `(() => {
      const owner = document.querySelector(${JSON.stringify(selector)})
      return Boolean(owner && owner.contains(document.activeElement))
    })()`,
    { timeoutMs: 5_000, description: `the focused ${surface} draft surface` }
  )
}

async function assertDraftSurfaceState(client, options) {
  const state = await readLatestStressState(client)
  if (state.sourceRevision !== options.exactRevision) {
    throw new Error(
      `${options.expectedFeedback} open changed canonical revision ` +
      `${options.exactRevision} to ${state.sourceRevision}`
    )
  }
  await assertDocumentStressInvariant(client, { ...options, state })
}

async function dismissCopyPicker(client) {
  await evaluateCdp(client, `(() => {
    const picker = document.querySelector('[data-testid="document-copy-picker"]')
    if (!picker) return false
    const button = picker.querySelector('button')
    if (!(button instanceof HTMLButtonElement)) {
      throw new Error('Document copy picker has no exact-source choice')
    }
    button.click()
    return true
  })()`)
  await waitForCdpValue(
    client,
    `!document.querySelector('[data-testid="document-copy-picker"]')`,
    { timeoutMs: 3_000, description: 'the dismissed Document copy picker' }
  )
}

async function waitForCanonicalSettle(client, options) {
  return waitForQuietSuccessfulState(client, {
    ...options,
    quietMs: 250
  })
}

async function waitForStableFeedback(client, options) {
  return waitForQuietSuccessfulState(client, {
    ...options,
    quietMs: 75
  })
}

async function waitForQuietSuccessfulState(client, {
  mode,
  minimumSequence,
  minimumRevision,
  exactRevision,
  expectedFeedback,
  requireDraftPreview = false,
  quietMs
}) {
  const deadline = Date.now() + 15_000
  let stableSignature = null
  let stableSince = 0
  let lastDiagnostic = null
  while (Date.now() < deadline) {
    const diagnostic = await readDocumentStressDiagnostic(client)
    lastDiagnostic = diagnostic
    const latest = diagnostic.latest
    const matchesRevision = latest && (
      exactRevision === undefined
        ? latest.sourceRevision >= minimumRevision
        : latest.sourceRevision === exactRevision
    )
    const matchesSequence = latest?.sequence >= minimumSequence
    const compileRevisionMatches = latest &&
      latest.previewSourceRevision === latest.sourceRevision +
        (latest.compileInputVariant === 'canonical' ? 0 : 1)
    const draftMatches = !requireDraftPreview ||
      latest?.compileInputVariant !== 'canonical'
    const feedbackMatches = feedbackMatchesExpectation(
      diagnostic.dom,
      expectedFeedback,
      latest
    )
    const valid = matchesRevision && matchesSequence &&
      latest.compileStatus === 'success' && !latest.compileError &&
      compileRevisionMatches && draftMatches && feedbackMatches &&
      !diagnostic.revisionOrderViolation && diagnostic.errors.length === 0 &&
      modeMatchesDom(diagnostic.dom, mode)
    if (valid) {
      const signature = [
        latest.sequence,
        latest.sourceRevision,
        latest.previewSourceRevision,
        latest.previewRenderGeneration,
        latest.compileInputVariant,
        latest.selectedRange?.join(':') ?? 'none'
      ].join('|')
      if (signature !== stableSignature) {
        stableSignature = signature
        stableSince = Date.now()
      } else if (Date.now() - stableSince >= quietMs) {
        return {
          ...latest,
          eventCount: diagnostic.eventCount
        }
      }
    } else {
      stableSignature = null
      stableSince = 0
    }
    await delay(25)
  }
  throw new Error(
    'Timed out waiting for a successful ordered Document stress state: ' +
    JSON.stringify(lastDiagnostic)
  )
}

async function assertDocumentStressInvariant(client, {
  mode,
  state,
  expectedFeedback
}) {
  const diagnostic = await readDocumentStressDiagnostic(client)
  const latest = state ?? diagnostic.latest
  if (!latest || latest.compileStatus !== 'success' || latest.compileError) {
    throw new Error(`Document plan is not compilable: ${JSON.stringify(diagnostic)}`)
  }
  const expectedPreviewRevision = latest.sourceRevision +
    (latest.compileInputVariant === 'canonical' ? 0 : 1)
  if (latest.previewSourceRevision !== expectedPreviewRevision) {
    throw new Error(`Preview identity is stale: ${JSON.stringify(diagnostic)}`)
  }
  if (diagnostic.revisionOrderViolation) {
    throw new Error(`Canonical revisions were reordered: ${JSON.stringify(diagnostic)}`)
  }
  if (diagnostic.errors.length > 0) {
    throw new Error(`Renderer error during stress trace: ${JSON.stringify(diagnostic)}`)
  }
  if (!modeMatchesDom(diagnostic.dom, mode)) {
    throw new Error(`Document mode changed during stress trace: ${JSON.stringify(diagnostic)}`)
  }
  if (!feedbackMatchesExpectation(diagnostic.dom, expectedFeedback, latest)) {
    throw new Error(`Document feedback is not visible: ${JSON.stringify(diagnostic)}`)
  }
}

async function readLatestStressState(client) {
  const state = await waitForCdpValue(
    client,
    `(() => {
      const stress = window.__tylinaDocumentStress
      const benchmark = window.__tylinaBenchmark
      const latest = stress?.events.at(-1) ?? (
        benchmark?.lastEvent?.detail
          ? {
              sequence: 0,
              sourceRevision: benchmark.lastEvent.detail.sourceRevision,
              previewSourceRevision:
                benchmark.lastEvent.detail.previewSourceRevision,
              previewRenderGeneration:
                benchmark.lastEvent.detail.previewRenderGeneration,
              compileStatus: benchmark.lastEvent.detail.compileStatus,
              compileError: benchmark.lastEvent.detail.compileError ?? null,
              compileInputVariant:
                benchmark.lastEvent.detail.compileInputVariant,
              selectedRange: benchmark.lastEvent.detail.selectedSourceRange
                ? [
                    benchmark.lastEvent.detail.selectedSourceRange.start.offset,
                    benchmark.lastEvent.detail.selectedSourceRange.end.offset
                  ]
                : null
            }
          : null
      )
      return latest
        ? { ...latest, eventCount: stress?.events.length ?? 0 }
        : null
    })()`,
    { timeoutMs: 5_000, description: 'the current Document stress state' }
  )
  if (state.compileStatus !== 'success') {
    throw new Error(`Stress step started from ${state.compileStatus} compile state`)
  }
  return state
}

async function waitForPersistedSource(mainFilePath, predicate, description) {
  const deadline = Date.now() + 5_000
  let lastSource = ''
  while (Date.now() < deadline) {
    lastSource = await readFile(mainFilePath, 'utf8')
    if (predicate(lastSource)) return lastSource
    await delay(25)
  }
  throw new Error(`Timed out waiting for ${description}; source=${lastSource}`)
}

function feedbackMatchesExpectation(dom, expectation, latest) {
  const caretVisible = dom.caretVisible && latest?.renderedPositions > 0
  const selectionVisible = dom.selectionVisible &&
    latest?.renderedSelectionBoxes > 0
  if (expectation === 'caret') return caretVisible
  if (expectation === 'selection') return selectionVisible
  if (expectation === 'lens') return dom.lensVisible && dom.activeInLens
  if (expectation === 'preamble') {
    return dom.preambleVisible && dom.activeInPreamble
  }
  return caretVisible || selectionVisible ||
    (dom.lensVisible && dom.activeInLens) ||
    (dom.preambleVisible && dom.activeInPreamble)
}

function modeMatchesDom(dom, mode) {
  if (mode === 'document-only') {
    return !dom.splitVisible && !dom.sourcePaneVisible &&
      String(dom.rootClass).includes('mode-document')
  }
  return dom.splitVisible && dom.sourcePaneVisible &&
    String(dom.rootClass).includes('mode-split')
}

function uniqueMarkerOffset(source, marker) {
  if (!marker) throw new Error('Stress operation requires a source marker')
  const first = source.indexOf(marker)
  const second = source.indexOf(marker, first + 1)
  if (first < 0 || second >= 0) {
    throw new Error(
      `Stress marker must occur exactly once: ${JSON.stringify(marker)}`
    )
  }
  return first
}

function stepResult(step, revisions) {
  return {
    index: step.index,
    id: step.id,
    kind: step.kind,
    ...revisions
  }
}

function key(keyValue, windowsVirtualKeyCode, {
  code = keyValue,
  modifiers = 0
} = {}) {
  return {
    key: keyValue,
    code,
    windowsVirtualKeyCode,
    modifiers
  }
}
