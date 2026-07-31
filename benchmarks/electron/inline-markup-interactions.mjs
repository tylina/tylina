import {
  evaluateCdp,
  waitForCdpValue
} from './cdp-client.mjs'
import {
  focusFixtureEditTarget,
  verifyCompileInputVariant
} from './edit-target.mjs'
import {
  dispatchKey,
  dispatchPrintableKey,
  measureSourceEdit
} from './source-interactions.mjs'
import { waitForPersistedSource } from './text-input-scenarios.mjs'

const ARROW_RIGHT_KEY = {
  key: 'ArrowRight',
  code: 'ArrowRight',
  windowsVirtualKeyCode: 39
}
const ARROW_LEFT_KEY = {
  key: 'ArrowLeft',
  code: 'ArrowLeft',
  windowsVirtualKeyCode: 37
}
const BACKSPACE_KEY = {
  key: 'Backspace',
  code: 'Backspace',
  windowsVirtualKeyCode: 8
}

export async function verifyInlineMarkupBoundaryCycle(
  client,
  {
    source,
    workspaceRootPath,
    mainFilePath,
    initialMarkerOffset,
    initialMarkerLength,
    readPersistedSource
  }
) {
  const content = 'emphasis target'
  const contentStart = uniqueSourceOffset(source, content)
  const contentEnd = contentStart + content.length
  const openingOffset = contentStart - 1
  const closingOffset = contentEnd
  const pairEnd = closingOffset + 1
  if (source[openingOffset] !== '_' || source[closingOffset] !== '_') {
    throw new Error('Inline-markup fixture has no complete emphasis pair')
  }

  await focusFixtureEditTarget(client, {
    markerOffset: contentEnd - 1,
    markerLength: 1,
    workspaceRootPath,
    mainFilePath,
    source
  })
  await verifyCompileInputVariant(client, 'inline-markup-source')
  await waitForCollapsedCaret(client, contentEnd)

  const rightBase = await readLatestEditorState(client)
  await dispatchKey(client, ARROW_RIGHT_KEY)
  await waitForCdpValue(
    client,
    `(() => {
      const events = window.__tylinaBenchmark.events
      return events.slice(${rightBase.eventCount}).some(({ detail }) => {
        const range = detail.selectedSourceRange
        return (
          detail.sourceRevision === ${rightBase.sourceRevision} &&
          detail.compileStatus === 'success' &&
          detail.compileInputVariant === 'inline-markup-source' &&
          range?.start.offset === ${pairEnd} &&
          range.end.offset === ${pairEnd} &&
          detail.selectedRenderedPositions.length > 0
        )
      })
    })()`,
    {
      timeoutMs: 5_000,
      description: 'the visible caret outside the emphasis closing marker'
    }
  )
  const visibleCaret = await waitForVisibleDocumentCaret(client)

  const deletion = await measureSourceEdit(
    client,
    () => dispatchKey(client, BACKSPACE_KEY),
    {
      expectedCaretDelta: 0,
      traceLabel: 'inline-marker-backspace'
    }
  )
  const brokenPair = `\\_${content}`
  const expectedBrokenSource =
    source.slice(0, openingOffset) +
    brokenPair +
    source.slice(pairEnd)
  await waitForPersistedSource(
    readPersistedSource,
    expectedBrokenSource,
    'the direct closing emphasis marker deletion'
  )
  await assertNoWorkspaceSaveIssue(client, 'closing marker deletion')
  const deletionState = await readActionState(client)
  assertCollapsedAction('closing marker Backspace', deletionState)

  const retypeBase = await readLatestEditorState(client)
  await dispatchPrintableKey(client, '_')
  await waitForPersistedSource(
    readPersistedSource,
    source,
    'the reformed emphasis pair'
  )
  await assertNoWorkspaceSaveIssue(client, 'closing marker retype')
  await waitForCdpValue(
    client,
    `(() => {
      const events = window.__tylinaBenchmark.events
      return events.slice(${retypeBase.eventCount}).some(({ detail }) => {
        const range = detail.selectedSourceRange
        return (
          detail.sourceRevision > ${retypeBase.sourceRevision} &&
          detail.compileStatus === 'success' &&
          detail.compileInputVariant === 'inline-markup-source' &&
          detail.previewSourceRevision === detail.sourceRevision + 1 &&
          range?.start.offset === ${pairEnd} &&
          range.end.offset === ${pairEnd} &&
          detail.selectedRenderedPositions.length > 0
        )
      })
    })()`,
    {
      timeoutMs: 15_000,
      description: 'the reformed emphasis pair preview and caret'
    }
  ).catch(async (error) => {
    const diagnostic = await readInlineMarkupDiagnostic(client, retypeBase.eventCount)
    throw new Error(
      `${error instanceof Error ? error.message : String(error)}; ` +
      `inline-markup trace=${JSON.stringify(diagnostic)}`
    )
  })
  const retypeState = await readActionState(client, retypeBase.eventCount)
  assertCollapsedAction('closing marker retype', retypeState)

  const nestedOpeningCaret = await verifyNestedOpeningMarkerCaret(client, {
    source,
    workspaceRootPath,
    mainFilePath
  })

  await focusFixtureEditTarget(client, {
    markerOffset: initialMarkerOffset,
    markerLength: initialMarkerLength,
    workspaceRootPath,
    mainFilePath,
    source
  })
  await verifyCompileInputVariant(client, 'inline-markup-source')

  return {
    contentEnd,
    outsideCaretOffset: pairEnd,
    deletionRevisionDelta:
      deletion.finalRevision - deletion.baseRevision,
    retypeRevisionDelta:
      retypeState.finalRevision - retypeBase.sourceRevision,
    visibleCaret,
    nestedOpeningCaret,
    autosaveConflictFree: true
  }
}

async function assertNoWorkspaceSaveIssue(client, action) {
  const issueKind = await evaluateCdp(
    client,
    `document.querySelector('.workspaceSaveNotice')?.dataset.kind ?? null`
  )
  if (issueKind) {
    throw new Error(`${action} left autosave paused by ${issueKind}`)
  }
}

async function verifyNestedOpeningMarkerCaret(
  client,
  { source, workspaceRootPath, mainFilePath }
) {
  const content = 'Block 关键词：'
  const contentStart = uniqueSourceOffset(source, content)
  const openingOffset = contentStart - 1
  if (source[openingOffset] !== '*') {
    throw new Error('Inline-markup fixture has no nested strong opening marker')
  }

  await focusFixtureEditTarget(client, {
    markerOffset: contentStart,
    markerLength: content.length,
    workspaceRootPath,
    mainFilePath,
    source
  })
  await verifyCompileInputVariant(client, 'inline-markup-source')
  const contentCaret = await waitForVisibleDocumentCaret(client)
  const boundaryBase = await readLatestEditorState(client)

  await dispatchKey(client, ARROW_LEFT_KEY)
  await waitForCollapsedCaret(client, contentStart)
  await dispatchKey(client, ARROW_LEFT_KEY)
  await waitForCollapsedCaret(client, openingOffset)
  await verifyCompileInputVariant(client, 'inline-markup-source')
  const markerCaret = await waitForVisibleDocumentCaret(client)
  const boundaryState = await readActionState(client, boundaryBase.eventCount)
  assertCollapsedAction('nested opening marker Left', boundaryState)

  if (markerCaret.height > contentCaret.height * 1.5) {
    throw new Error(
      'Nested opening marker caret inherited outer block geometry: ' +
      JSON.stringify({ contentCaret, markerCaret })
    )
  }

  return {
    contentOffset: contentStart,
    markerOffset: openingOffset,
    contentCaretHeight: contentCaret.height,
    markerCaretHeight: markerCaret.height
  }
}

function uniqueSourceOffset(source, value) {
  const offset = source.indexOf(value)
  if (offset < 0 || source.indexOf(value, offset + value.length) >= 0) {
    throw new Error(`Inline-markup fixture must contain one ${value}`)
  }
  return offset
}

async function waitForCollapsedCaret(client, offset) {
  await waitForCdpValue(
    client,
    `(() => {
      const detail = window.__tylinaBenchmark.events.at(-1)?.detail
      const range = detail?.selectedSourceRange
      return Boolean(
        range?.start.offset === ${offset} &&
        range.end.offset === ${offset} &&
        detail.selectedRenderedPositions.length > 0
      )
    })()`,
    { timeoutMs: 5_000, description: `the Document caret at ${offset}` }
  )
}

async function waitForVisibleDocumentCaret(client) {
  return waitForCdpValue(
    client,
    `(() => {
      const caret = document.querySelector(
        '[data-testid="source-caret"][data-primary="true"]'
      )
      const pulse = caret?.querySelector('.sourceCaretPulse')
      if (!(caret instanceof HTMLElement) || !(pulse instanceof HTMLElement)) {
        return null
      }
      const caretRect = caret.getBoundingClientRect()
      const pulseRect = pulse.getBoundingClientRect()
      if (caretRect.height <= 0 || pulseRect.width <= 0) return null
      return {
        height: caretRect.height,
        pulseWidth: pulseRect.width,
        mappingPending: caret.dataset.mappingPending
      }
    })()`,
    { timeoutMs: 3_000, description: 'the primary Document caret DOM' }
  )
}

function readLatestEditorState(client) {
  return evaluateCdp(client, `(() => {
    const events = window.__tylinaBenchmark.events
    const detail = events.at(-1)?.detail
    return {
      eventCount: events.length,
      sourceRevision: detail?.sourceRevision ?? null
    }
  })()`)
}

function readActionState(client, startIndex = 0) {
  return evaluateCdp(client, `(() => {
    const events = window.__tylinaBenchmark.events.slice(${startIndex})
    const final = events.at(-1)?.detail
    return {
      expandedRanges: events.filter(({ detail }) => {
        const range = detail.selectedSourceRange
        return range && range.start.offset !== range.end.offset
      }).map(({ detail }) => [
        detail.selectedSourceRange.start.offset,
        detail.selectedSourceRange.end.offset
      ]),
      compileErrors: events
        .filter(({ detail }) => detail.compileStatus === 'error')
        .map(({ detail }) => detail.compileError),
      sourceLensOpen: Boolean(
        document.querySelector('[data-testid="source-lens"]')
      ),
      finalRevision: final?.sourceRevision ?? null
    }
  })()`)
}

function readInlineMarkupDiagnostic(client, startIndex) {
  return evaluateCdp(client, `(() => ({
    events: window.__tylinaBenchmark.events.slice(${startIndex}).map(
      ({ detail }) => ({
        sourceRevision: detail.sourceRevision,
        previewSourceRevision: detail.previewSourceRevision,
        compileStatus: detail.compileStatus,
        compileError: detail.compileError,
        compileInputVariant: detail.compileInputVariant,
        selectedRange: detail.selectedSourceRange && [
          detail.selectedSourceRange.start.offset,
          detail.selectedSourceRange.end.offset
        ],
        renderedPositions: detail.selectedRenderedPositions.length
      })
    ),
    caretCount: document.querySelectorAll(
      '[data-testid="source-caret"]'
    ).length,
    sourceLensOpen: Boolean(
      document.querySelector('[data-testid="source-lens"]')
    )
  }))()`)
}

function assertCollapsedAction(label, state) {
  if (
    state.expandedRanges.length > 0 ||
    state.compileErrors.length > 0 ||
    state.sourceLensOpen
  ) {
    throw new Error(
      `${label} entered selection, Lens, or a compile error: ` +
      JSON.stringify(state)
    )
  }
}
