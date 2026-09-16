import { readFile } from 'node:fs/promises'

import { delay, evaluateCdp, waitForCdpValue } from './cdp-client.mjs'
import {
  assertDocumentInteractionFeedback,
  readDocumentInteractionFeedback,
  waitForDocumentInteractionFeedback
} from './document-interaction-feedback.mjs'
import { focusFixtureEditTarget } from './edit-target.mjs'
import { dispatchKey } from './source-interactions.mjs'

const PRIMARY_MODIFIER = process.platform === 'darwin' ? 4 : 2
const SHIFT_MODIFIER = 8
const KEYS = Object.freeze({
  ArrowLeft: key('ArrowLeft', 37),
  ArrowUp: key('ArrowUp', 38),
  ArrowDown: key('ArrowDown', 40),
  ShiftArrowUp: key('ArrowUp', 38, SHIFT_MODIFIER),
  ShiftArrowDown: key('ArrowDown', 40, SHIFT_MODIFIER),
  Backspace: key('Backspace', 8),
  Delete: key('Delete', 46),
  Enter: key('Enter', 13),
  Escape: key('Escape', 27),
  DocumentEnd: key('End', 35, PRIMARY_MODIFIER),
  Undo: key('z', 90, PRIMARY_MODIFIER, 'KeyZ')
})

const DEEP_NESTED_MARKER = 'Deep nested alpha'
const FIRST_BODY_MARKER = 'Interaction matrix'
const CROSS_PAGE_ANCHOR = 'Cross page anchor alpha'
const CROSS_PAGE_FOCUS = 'Cross page focus omega'
const IME_TEXT = '测试'

export async function verifyDeepNestedDocumentIme(options) {
  const markerOffset = uniqueOffset(options.source, DEEP_NESTED_MARKER)
  const insertionOffset = markerOffset + 1
  await focusMarker(options, DEEP_NESTED_MARKER)
  const before = await readDocumentInteractionFeedback(options.client)
  const beforeSource = await readFile(options.mainFilePath, 'utf8')

  await options.client.send('Input.imeSetComposition', {
    text: 'ceshi',
    selectionStart: 5,
    selectionEnd: 5
  })
  await waitForCdpValue(options.client, `(() => {
    const bridge = document.querySelector('[data-testid="document-input-bridge"]')
    const detail = window.__tylinaBenchmark.events.at(-1)?.detail
    return bridge?.dataset.composing === 'true' &&
      detail?.sourceRevision === ${before.sourceRevision} &&
      detail.previewSourceRevision === detail.sourceRevision + 1 &&
      detail.compileStatus === 'success'
  })()`, {
    timeoutMs: 5_000,
    description: 'deep nested IME preedit preview without a canonical revision'
  })
  await assertPersistedSource(options.mainFilePath, beforeSource,
    'deep nested IME preedit')

  await options.client.send('Input.insertText', { text: IME_TEXT })
  const expectedSource = beforeSource.slice(0, insertionOffset) + IME_TEXT +
    beforeSource.slice(insertionOffset)
  const committed = await waitForCanonicalSource(options, {
    afterRevision: before.sourceRevision,
    expectedSource,
    description: 'deep nested IME commit'
  })
  await dispatchKey(options.client, KEYS.Undo)
  await waitForCanonicalSource(options, {
    afterRevision: committed.sourceRevision,
    expectedSource: beforeSource,
    description: 'deep nested IME one-step Undo'
  })

  return {
    target: 'deep-nested-ime',
    insertionOffset,
    committedRange: committed.selectedRange,
    revisionDelta: committed.sourceRevision - before.sourceRevision
  }
}

export async function verifySourceLensNativeInput(options) {
  await focusMarker(options, DEEP_NESTED_MARKER)
  const before = await readDocumentInteractionFeedback(options.client)
  const beforeSource = await readFile(options.mainFilePath, 'utf8')
  const insertionOffset = uniqueOffset(options.source, DEEP_NESTED_MARKER) + 1

  await dispatchSourceLensTrigger(options.client)
  const initial = await waitForLensState(options.client, {
    description: 'the Typst-native Source Lens opened from Document input'
  })
  await options.client.send('Input.insertText', { text: '[alpha ' })
  const typed = await waitForLensState(options.client, {
    minimumLength: initial.valueLength + '[alpha '.length,
    description: 'Source Lens plain Typst symbol input'
  })
  await options.client.send('Input.imeSetComposition', {
    text: 'ceshi',
    selectionStart: 5,
    selectionEnd: 5
  })
  await assertPersistedSource(options.mainFilePath, beforeSource,
    'Source Lens IME preedit')
  await options.client.send('Input.insertText', { text: IME_TEXT })
  const composed = await waitForLensState(options.client, {
    minimumLength: typed.valueLength + IME_TEXT.length,
    description: 'Source Lens IME commit'
  })
  await dispatchKey(options.client, KEYS.ArrowLeft)
  await dispatchKey(options.client, KEYS.Backspace)
  const backspaced = await waitForLensState(options.client, {
    exactLength: composed.valueLength - 1,
    description: 'Source Lens Backspace'
  })
  await dispatchKey(options.client, KEYS.Delete)
  const deleted = await waitForLensState(options.client, {
    exactLength: backspaced.valueLength - 1,
    description: 'Source Lens Delete'
  })
  await waitForCompilableLensDraft(options.client)
  const closed = deleted
  await dispatchKey(options.client, KEYS.Enter)
  const expectedSource = beforeSource.slice(0, insertionOffset) +
    '#[alpha ]' + beforeSource.slice(insertionOffset)
  const committed = await waitForCanonicalSource(options, {
    afterRevision: before.sourceRevision,
    expectedSource,
    description: 'Source Lens Enter commit'
  })
  await dispatchKey(options.client, KEYS.Undo)
  await waitForCanonicalSource(options, {
    afterRevision: committed.sourceRevision,
    expectedSource: beforeSource,
    description: 'Source Lens commit one-step Undo'
  })

  return {
    target: 'source-lens-native-input',
    sourceRevision: before.sourceRevision,
    initialLength: initial.valueLength,
    composedLength: composed.valueLength,
    committedLength: closed.valueLength,
    committedRange: committed.selectedRange
  }
}

export async function verifyCrossPageKeyboardSelection(options) {
  const reverse = Boolean(options.reverse)
  const startMarker = reverse ? CROSS_PAGE_FOCUS : CROSS_PAGE_ANCHOR
  const destinationMarker = reverse ? CROSS_PAGE_ANCHOR : CROSS_PAGE_FOCUS
  const direction = reverse ? 'ShiftArrowUp' : 'ShiftArrowDown'
  const startOffset = uniqueOffset(options.source, startMarker) + 1
  const destinationOffset = uniqueOffset(options.source, destinationMarker) + 1
  const pages = await readProviderPageIndexes(options, [
    startOffset,
    destinationOffset
  ])
  if (pages[0] === pages[1]) {
    throw new Error('Cross-page keyboard fixture endpoints share one page')
  }

  await focusMarker(options, startMarker)
  const before = await readDocumentInteractionFeedback(options.client)
  const beforeSource = await readFile(options.mainFilePath, 'utf8')
  let state = before
  for (let step = 1; step <= 12; step += 1) {
    await dispatchKey(options.client, KEYS[direction])
    state = await waitForDocumentInteractionFeedback(options.client, {
      afterEventCount: state.eventCount,
      previousSelectedRange: state.selectedRange,
      description: `${direction} cross-page selection step ${step}`
    })
    const reached = await readCrossPageKeyboardState(options.client, {
      startOffset,
      destinationOffset,
      pages
    })
    if (reached) {
      if (state.sourceRevision !== before.sourceRevision) {
        throw new Error('Cross-page Shift selection changed the source revision')
      }
      await assertPersistedSource(options.mainFilePath, beforeSource,
        'cross-page Shift selection')
      return { direction, steps: step, ...reached }
    }
  }
  throw new Error(
    `${direction} did not extend the provider-backed selection across pages: ` +
    JSON.stringify(state)
  )
}

export async function verifyLongPreambleInteraction(options) {
  const beforeSource = await readFile(options.mainFilePath, 'utf8')
  await focusMarker(options, FIRST_BODY_MARKER)
  const before = await readDocumentInteractionFeedback(options.client)
  await requestPreambleAtBoundary(options.client)
  const promptState = await evaluateCdp(options.client, `(() => ({
    prompt: Boolean(document.querySelector('[data-preamble-open-suggestion]')),
    preamble: Boolean(document.querySelector('[data-testid="document-preamble-area"]')),
    bridgeFocused: document.activeElement?.dataset?.testid === 'document-input-bridge'
  }))()`)
  if (!promptState.prompt || promptState.preamble || !promptState.bridgeFocused) {
    throw new Error(
      `Preamble boundary did not remain confirm-first: ${JSON.stringify(promptState)}`
    )
  }
  await assertPersistedSource(options.mainFilePath, beforeSource,
    'Preamble confirmation prompt')

  await dispatchKey(options.client, KEYS.Enter)
  const longArea = await waitForCdpValue(options.client, `(() => {
    const area = document.querySelector('[data-testid="document-preamble-area"]')
    const surface = area?.closest('.documentSurface')
    const cursor = area?.querySelector('.cursors-layer > .cursor')
    const areaRect = area?.getBoundingClientRect()
    const surfaceRect = surface?.getBoundingClientRect()
    const cursorRect = cursor?.getBoundingClientRect()
    const active = document.activeElement
    if (!area || !surface || !areaRect || !surfaceRect || !cursorRect ||
        !area.contains(active)) return null
    const cursorVisible = cursorRect.width > 0 && cursorRect.height > 0 &&
      cursorRect.bottom >= surfaceRect.top && cursorRect.top <= surfaceRect.bottom
    return areaRect.height >= 640 && surface.scrollHeight > surface.clientHeight &&
      cursorVisible
      ? {
          areaHeight: areaRect.height,
          surfaceClientHeight: surface.clientHeight,
          surfaceScrollHeight: surface.scrollHeight,
          cursorTop: cursorRect.top
        }
      : null
  })()`, {
    timeoutMs: 5_000,
    description: 'long Preamble with a visible owned Monaco caret'
  })

  await options.client.send('Input.insertText', { text: '\n// matrix draft ' })
  await waitForPreambleDraft(options.client, before.sourceRevision,
    'long Preamble draft input')
  await options.client.send('Input.imeSetComposition', {
    text: 'ceshi',
    selectionStart: 5,
    selectionEnd: 5
  })
  await assertPersistedSource(options.mainFilePath, beforeSource,
    'long Preamble IME preedit')
  await options.client.send('Input.insertText', { text: IME_TEXT })
  await waitForPreambleDraft(options.client, before.sourceRevision,
    'long Preamble IME commit')
  await dispatchKey(options.client, KEYS.ArrowLeft)
  await dispatchKey(options.client, KEYS.Backspace)
  await dispatchKey(options.client, KEYS.Delete)
  await dispatchKey(options.client, KEYS.Enter)
  await waitForPreambleDraft(options.client, before.sourceRevision,
    'long Preamble Backspace, Delete, and Enter')
  await assertPersistedSource(options.mainFilePath, beforeSource,
    'long Preamble local draft')
  await dispatchKey(options.client, KEYS.Escape)
  const cancelled = await waitForDocumentSurface(options.client,
    'long Preamble cancel focus return')
  await assertPersistedSource(options.mainFilePath, beforeSource,
    'long Preamble cancel')

  await focusMarker(options, FIRST_BODY_MARKER)
  await requestPreambleAtBoundary(options.client)
  await dispatchKey(options.client, KEYS.Enter)
  await waitForCdpValue(options.client, `document.querySelector(
    '[data-testid="document-preamble-area"]')?.contains(document.activeElement)`, {
    timeoutMs: 5_000,
    description: 'reopened long Preamble focus'
  })
  await dispatchKey(options.client, KEYS.DocumentEnd)
  await dispatchKey(options.client, KEYS.ArrowDown)
  const exited = await waitForDocumentSurface(options.client,
    'long Preamble Down exit with immediate Document caret')
  await assertPersistedSource(options.mainFilePath, beforeSource,
    'long Preamble Down exit')

  return {
    target: 'long-preamble',
    areaHeight: longArea.areaHeight,
    scrollOverflow: longArea.surfaceScrollHeight - longArea.surfaceClientHeight,
    cancelRange: cancelled.selectedRange,
    exitRange: exited.selectedRange
  }
}

async function focusMarker(options, marker) {
  const markerOffset = uniqueOffset(options.source, marker)
  await focusFixtureEditTarget(options.client, {
    markerOffset,
    markerLength: marker.length,
    workspaceRootPath: options.workspaceRootPath,
    mainFilePath: options.mainFilePath,
    source: options.source
  })
  const state = await readDocumentInteractionFeedback(options.client)
  assertDocumentInteractionFeedback(state, `${marker} initial focus`)
  return state
}

async function requestPreambleAtBoundary(client) {
  for (let step = 0; step < 12; step += 1) {
    if (await evaluateCdp(client,
      `Boolean(document.querySelector('[data-preamble-open-suggestion]'))`)) return
    await dispatchKey(client, KEYS.ArrowUp)
    await delay(32)
  }
  throw new Error('ArrowUp did not offer the Preamble confirmation prompt')
}

async function waitForPreambleDraft(client, sourceRevision, description) {
  return waitForCdpValue(client, `(() => {
    const detail = window.__tylinaBenchmark.events.at(-1)?.detail
    const area = document.querySelector('[data-testid="document-preamble-area"]')
    return detail?.sourceRevision === ${sourceRevision} &&
      detail.compileInputVariant === 'preamble' &&
      detail.previewSourceRevision === detail.sourceRevision + 1 &&
      detail.compileStatus === 'success' && !detail.compileError &&
      area?.contains(document.activeElement)
      ? true
      : null
  })()`, { timeoutMs: 15_000, description })
}

async function waitForLensState(client, {
  exactLength = null,
  minimumLength = null,
  description
}) {
  return waitForCdpValue(client, `(() => {
    const lens = document.querySelector('[data-testid="source-lens"]')
    const host = lens?.closest('.sourceLensPageHost')
    const valueLength = Number(host?.getAttribute('data-source-lens-value-length'))
    const cursor = lens?.querySelector('.cursors-layer > .cursor')
    const cursorRect = cursor?.getBoundingClientRect()
    if (!lens?.contains(document.activeElement) || !Number.isFinite(valueLength) ||
        !cursorRect?.width || !cursorRect?.height) return null
    if (${exactLength} !== null && valueLength !== ${exactLength}) return null
    if (${minimumLength} !== null && valueLength < ${minimumLength}) return null
    return { valueLength, cursor: [cursorRect.x, cursorRect.y] }
  })()`, { timeoutMs: 5_000, description })
}

async function waitForCompilableLensDraft(client) {
  return waitForCdpValue(client, `(() => {
    const detail = window.__tylinaBenchmark.events.at(-1)?.detail
    const lens = document.querySelector('[data-testid="source-lens"]')
    return detail?.compileInputVariant === 'source-lens' &&
      detail.previewSourceRevision === detail.sourceRevision + 1 &&
      detail.compileStatus === 'success' && !detail.compileError &&
      lens?.contains(document.activeElement) &&
      !document.querySelector('.suggest-widget.visible')
      ? true
      : null
  })()`, {
    timeoutMs: 15_000,
    description: 'a compilable Source Lens draft before Enter'
  })
}

async function waitForDocumentSurface(client, description) {
  await waitForCdpValue(client, `(() => {
    const bridge = document.querySelector('[data-testid="document-input-bridge"]')
    const caret = document.querySelector(
      '[data-testid="source-caret"][data-primary="true"]'
    )
    return document.activeElement === bridge &&
      caret?.getAttribute('data-mapping-pending') === 'false' &&
      !document.querySelector('[data-testid="source-lens"]') &&
      !document.querySelector('[data-testid="document-preamble-area"]')
  })()`, { timeoutMs: 5_000, description })
  const state = await readDocumentInteractionFeedback(client)
  assertDocumentInteractionFeedback(state, description)
  return state
}

async function waitForCanonicalSource(options, {
  afterRevision,
  expectedSource,
  description
}) {
  const deadline = Date.now() + 15_000
  let state = null
  let persisted = null
  while (Date.now() < deadline) {
    state = await readDocumentInteractionFeedback(options.client)
    persisted = await readFile(options.mainFilePath, 'utf8')
    if (
      persisted === expectedSource &&
      state.sourceRevision > afterRevision &&
      state.compileStatus === 'success' &&
      !state.compileError &&
      state.feedbackSurface === 'document'
    ) return state
    await delay(20)
  }
  throw new Error(
    `${description} did not settle: ` +
    JSON.stringify({ state, exactSource: persisted === expectedSource })
  )
}

async function readProviderPageIndexes(options, offsets) {
  const pages = await evaluateCdp(options.client, `(async () => {
    const api = window.tylina?.documentIntelligence
    const detail = window.__tylinaBenchmark.events.at(-1)?.detail
    if (!api || !detail) return null
    const mainFilePath = ${JSON.stringify(options.mainFilePath)}
    const workspace = {
      rootPath: ${JSON.stringify(options.workspaceRootPath)},
      mainFilePath,
      rootAccess: 'filesystem',
      filePaths: [mainFilePath],
      files: { [mainFilePath]: { path: mainFilePath, contents: ${JSON.stringify(options.source)} } },
      resources: {},
      sourceRevision: detail.sourceRevision,
      renderGeneration: detail.renderGeneration
    }
    const pages = []
    for (const offset of ${JSON.stringify(offsets)}) {
      const positions = await api.renderedPositionsForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset
      })
      pages.push(positions.find((position) => position.kind === 'text')?.pageIndex ??
        positions[0]?.pageIndex ?? null)
    }
    return pages
  })()`)
  if (!Array.isArray(pages) || pages.some((page) => !Number.isInteger(page))) {
    throw new Error(`Cross-page keyboard endpoints lack provider geometry: ${JSON.stringify(pages)}`)
  }
  return pages
}

function readCrossPageKeyboardState(client, {
  startOffset,
  destinationOffset,
  pages
}) {
  const low = Math.min(startOffset, destinationOffset)
  const high = Math.max(startOffset, destinationOffset)
  return waitForCdpValue(client, `(() => {
    const detail = window.__tylinaBenchmark.events.at(-1)?.detail
    const range = detail?.selectedSourceRange
    const selectedPages = [...new Set(
      (detail?.selectedRenderedSelectionBoxes ?? []).map((box) => box.pageIndex)
    )]
    return range?.start.offset <= ${low} && range?.end.offset >= ${high} &&
      selectedPages.length >= 2
      ? {
          range: [range.start.offset, range.end.offset],
          pages: selectedPages,
          endpointPages: ${JSON.stringify(pages)}
        }
      : null
  })()`, {
    timeoutMs: 500,
    pollIntervalMs: 2,
    description: 'settled cross-page keyboard selection boxes'
  }).catch(() => null)
}

async function assertPersistedSource(mainFilePath, expected, label) {
  const actual = await readFile(mainFilePath, 'utf8')
  if (actual !== expected) {
    throw new Error(`${label} escaped its local editing transaction`)
  }
}

async function dispatchSourceLensTrigger(client) {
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

function uniqueOffset(source, marker) {
  const first = source.indexOf(marker)
  const second = source.indexOf(marker, first + 1)
  if (first < 0 || second >= 0) {
    throw new Error(`Matrix marker must occur exactly once: ${marker}`)
  }
  return first
}

function key(keyValue, windowsVirtualKeyCode, modifiers = 0, code = keyValue) {
  return { key: keyValue, code, windowsVirtualKeyCode, modifiers }
}
