import { dragScrollToPoint, assertDragScrollStopped } from './document-drag-edge-scroll.mjs'
import { readFile } from 'node:fs/promises'

import { delay, evaluateCdp, waitForCdpValue } from './cdp-client.mjs'
import { verifyDocumentCopyInteraction } from './document-copy-interactions.mjs'
import {
  assertDocumentInteractionFeedback,
  readDocumentInteractionFeedback,
  waitForDocumentInteractionFeedback
} from './document-interaction-feedback.mjs'
import { focusFixtureEditTarget } from './edit-target.mjs'
import {
  verifyCrossPageKeyboardSelection,
  verifyDeepNestedDocumentIme,
  verifyLongPreambleInteraction,
  verifySourceLensNativeInput
} from './document-interaction-matrix-extended.mjs'
import { verifySelectionLadderInteraction } from './selection-ladder-interactions.mjs'
import { dispatchKey } from './source-interactions.mjs'

const PRIMARY_MODIFIER = process.platform === 'darwin' ? 4 : 2
const SHIFT_MODIFIER = 8
const KEYS = Object.freeze({
  ArrowLeft: key('ArrowLeft', 37),
  ArrowUp: key('ArrowUp', 38),
  ArrowRight: key('ArrowRight', 39),
  ArrowDown: key('ArrowDown', 40),
  ShiftArrowLeft: key('ArrowLeft', 37, SHIFT_MODIFIER),
  ShiftArrowUp: key('ArrowUp', 38, SHIFT_MODIFIER),
  ShiftArrowRight: key('ArrowRight', 39, SHIFT_MODIFIER),
  ShiftArrowDown: key('ArrowDown', 40, SHIFT_MODIFIER),
  Backspace: key('Backspace', 8),
  Delete: key('Delete', 46),
  Enter: key('Enter', 13),
  Escape: key('Escape', 27),
  Undo: key('z', 90, PRIMARY_MODIFIER, 'KeyZ')
})

const TEXT_TARGETS = Object.freeze([
  target('multi-source-line-paragraph', 'Matrix paragraph alpha'),
  target('nested-block', 'Nested content alpha'),
  target('multi-content-structure', 'Nested left alpha'),
  target('deep-nested-inline', 'Deep nested alpha'),
  target('table-cell', 'Table alpha'),
  target('figure-caption', 'Figure caption alpha'),
  target('theorem-body', 'Theorem body alpha')
])

const STRUCTURE_TARGETS = Object.freeze([
  structureTarget(
    'labeled-heading',
    'Interaction matrix',
    ['= Interaction matrix', '<matrix-heading>']
  ),
  structureTarget(
    'figure-table-caption-label',
    'Figure caption alpha',
    ['#figure(', 'table(', 'caption:', '<matrix-figure>']
  ),
  structureTarget(
    'theorem-label',
    'Theorem body alpha',
    ['#matrix-theorem(', '<matrix-theorem-label>']
  )
])

export async function runDocumentInteractionMatrix({
  client,
  mode,
  workspaceRootPath,
  mainFilePath,
  source,
  targetIds = null
}) {
  const includesTarget = (id) => !targetIds || targetIds.has(id)
  const operationResults = []
  for (const entry of TEXT_TARGETS.filter((entry) => includesTarget(entry.id))) {
    for (const keyName of [
      'ArrowLeft',
      'ArrowRight',
      'ArrowUp',
      'ArrowDown'
    ]) {
      operationResults.push(await verifyNavigationOperation({
        client,
        mode,
        workspaceRootPath,
        mainFilePath,
        source,
        target: entry,
        keyName
      }))
    }
    for (const keyName of [
      'ShiftArrowLeft',
      'ShiftArrowRight',
      'ShiftArrowUp',
      'ShiftArrowDown'
    ]) {
      operationResults.push(await verifySelectionOperation({
        client,
        mode,
        workspaceRootPath,
        mainFilePath,
        source,
        target: entry,
        keyName
      }))
    }
    for (const keyName of ['Backspace', 'Delete', 'Enter']) {
      operationResults.push(await verifyCanonicalTextOperation({
        client,
        mode,
        workspaceRootPath,
        mainFilePath,
        source,
        target: entry,
        keyName
      }))
    }
  }

  const structureResults = []
  for (const entry of STRUCTURE_TARGETS.filter((entry) => includesTarget(entry.id))) {
    const ladder = await verifyProviderSelectionLadder({
      client,
      workspaceRootPath,
      mainFilePath,
      source,
      target: entry
    })
    structureResults.push({ id: entry.id, ladder })
    for (const keyName of ['Backspace', 'Delete']) {
      operationResults.push(await verifyStructureDeletionOperation({
        client,
        mode,
        workspaceRootPath,
        mainFilePath,
        source,
        target: entry,
        keyName
      }))
    }
    operationResults.push(await verifyStructureEnterOperation({
      client,
      mode,
      workspaceRootPath,
      mainFilePath,
      source,
      target: entry
    }))
  }

  const partialCopy = includesTarget('partial-copy')
    ? await verifyPartialCopy({
        client,
        workspaceRootPath,
        mainFilePath,
        source
      })
    : null
  const crossPageDrag = includesTarget('cross-page-drag') || includesTarget('cross-page-autoscroll') || includesTarget('cross-page-autoscroll-up')
    ? await verifyCrossPageDrag({
        client,
        workspaceRootPath,
        mainFilePath,
        source,
        autoScroll: includesTarget('cross-page-autoscroll') || includesTarget('cross-page-autoscroll-up'),
        reverse: Boolean(targetIds?.has('cross-page-autoscroll-up'))
      })
    : null
  const deepNestedIme = includesTarget('deep-nested-ime')
    ? await verifyDeepNestedDocumentIme({
        client,
        workspaceRootPath,
        mainFilePath,
        source
      })
    : null
  const sourceLensNativeInput = includesTarget('source-lens-native-input')
    ? await verifySourceLensNativeInput({
        client,
        workspaceRootPath,
        mainFilePath,
        source
      })
    : null
  const crossPageKeyboard = []
  if (includesTarget('cross-page-shift-down')) {
    crossPageKeyboard.push(await verifyCrossPageKeyboardSelection({
      client,
      workspaceRootPath,
      mainFilePath,
      source,
      reverse: false
    }))
  }
  if (includesTarget('cross-page-shift-up')) {
    crossPageKeyboard.push(await verifyCrossPageKeyboardSelection({
      client,
      workspaceRootPath,
      mainFilePath,
      source,
      reverse: true
    }))
  }
  const longPreamble = includesTarget('long-preamble')
    ? await verifyLongPreambleInteraction({
        client,
        workspaceRootPath,
        mainFilePath,
        source
      })
    : null

  const finalSource = await readFile(mainFilePath, 'utf8')
  if (finalSource !== source) {
    throw new Error(`${mode} matrix did not restore its original source`)
  }
  await assertRevisionOrder(client, `${mode} matrix`)

  return {
    mode,
    operationCount: operationResults.length,
    operationResults,
    structureResults,
    partialCopy,
    crossPageDrag,
    deepNestedIme,
    sourceLensNativeInput,
    crossPageKeyboard,
    longPreamble,
    consistency: createConsistencyRecord({
      operationResults,
      structureResults,
      partialCopy,
      crossPageDrag,
      deepNestedIme,
      sourceLensNativeInput,
      crossPageKeyboard,
      longPreamble
    })
  }
}

async function verifyNavigationOperation(options) {
  const before = await focusTarget(options)
  const beforeSource = await readFile(options.mainFilePath, 'utf8')
  await dispatchKey(options.client, KEYS[options.keyName])
  const after = await waitForDocumentInteractionFeedback(options.client, {
    afterEventCount: before.eventCount,
    previousSignature: before.signature,
    description: `${options.target.id} ${options.keyName} feedback`
  })
  assertDocumentInteractionFeedback(after, `${options.target.id} ${options.keyName}`)
  if (
    (options.keyName === 'ArrowLeft' || options.keyName === 'ArrowRight') &&
    after.feedbackSurface === 'document' &&
    after.selectedRange[0] === before.selectedRange[0] &&
    after.selectedRange[1] === before.selectedRange[1]
  ) {
    throw new Error(
      `${options.target.id} ${options.keyName} changed presentation without ` +
      `advancing its source-backed caret: ${JSON.stringify({ before, after })}`
    )
  }
  if (after.sourceRevision !== before.sourceRevision) {
    throw new Error(`${options.target.id} ${options.keyName} changed revision`)
  }
  if (await readFile(options.mainFilePath, 'utf8') !== beforeSource) {
    throw new Error(`${options.target.id} ${options.keyName} changed source`)
  }
  await dismissDraftSurface(options.client, after)
  return operationResult(options, before, after, 'navigation')
}

async function verifySelectionOperation(options) {
  const before = await focusTarget(options)
  await dispatchKey(options.client, KEYS[options.keyName])
  const settled = await waitForRenderedDocumentSelection(
    options.client,
    before.sourceRevision,
    `${options.target.id} ${options.keyName}`
  )
  assertDocumentInteractionFeedback(
    settled,
    `${options.target.id} ${options.keyName}`
  )
  const hasDocumentSelection = settled.selectedRange[0] !== settled.selectedRange[1] &&
    settled.renderedSelectionBoxCount > 0
  if (!hasDocumentSelection) {
    throw new Error(
      `${options.target.id} ${options.keyName} produced no visible selection`
    )
  }
  return operationResult(options, before, settled, 'selection')
}

async function waitForRenderedDocumentSelection(client, sourceRevision, label) {
  await waitForCdpValue(client, `(() => {
    const detail = window.__tylinaBenchmark.events.at(-1)?.detail
    const range = detail?.selectedSourceRange
    return detail?.sourceRevision === ${sourceRevision} &&
      range?.start.offset !== range?.end.offset &&
      detail.selectedRenderedSelectionBoxes.length > 0 &&
      [...document.querySelectorAll('[data-testid="source-selection-box"]')]
        .some((element) => {
          const rect = element.getBoundingClientRect()
          return rect.width > 0 && rect.height > 0
        })
  })()`, {
    timeoutMs: 5_000,
    description: `${label} settled rendered selection boxes`
  })
  return readDocumentInteractionFeedback(client)
}

async function verifyCanonicalTextOperation(options) {
  const before = await focusTarget(options)
  const beforeSource = await readFile(options.mainFilePath, 'utf8')
  await dispatchKey(options.client, KEYS[options.keyName])
  const applied = await waitForCanonicalChange(options.client, {
    previousRevision: before.sourceRevision,
    previousEventCount: before.eventCount,
    previousSource: beforeSource,
    mainFilePath: options.mainFilePath,
    description: `${options.target.id} ${options.keyName}`
  })
  await undoCanonicalChange(options.client, {
    applied,
    originalSource: beforeSource,
    mainFilePath: options.mainFilePath,
    description: `${options.target.id} ${options.keyName}`
  })
  return {
    ...operationResult(options, before, applied.state, 'canonical'),
    appliedSourceLength: applied.source.length
  }
}

async function verifyStructureDeletionOperation(options) {
  const selected = await selectStructureTarget(options)
  const beforeSource = await readFile(options.mainFilePath, 'utf8')
  await dispatchKey(options.client, KEYS[options.keyName])
  const applied = await waitForCanonicalChange(options.client, {
    previousRevision: selected.sourceRevision,
    previousEventCount: selected.eventCount,
    previousSource: beforeSource,
    mainFilePath: options.mainFilePath,
    description: `${options.target.id} structure ${options.keyName}`
  })
  for (const fragment of options.target.requiredFragments) {
    if (applied.source.includes(fragment)) {
      throw new Error(
        `${options.target.id} ${options.keyName} left structure fragment ${fragment}`
      )
    }
  }
  await undoCanonicalChange(options.client, {
    applied,
    originalSource: beforeSource,
    mainFilePath: options.mainFilePath,
    description: `${options.target.id} structure ${options.keyName}`
  })
  return {
    id: `${options.target.id}:${options.keyName}`,
    target: options.target.id,
    key: options.keyName,
    kind: 'structure-delete',
    range: selected.selectedRange,
    appliedSourceLength: applied.source.length,
    feedbackSurface: applied.state.feedbackSurface
  }
}

async function verifyStructureEnterOperation(options) {
  const selected = await selectStructureTarget(options)
  const beforeSource = await readFile(options.mainFilePath, 'utf8')
  await dispatchKey(options.client, KEYS.Enter)
  await waitForCdpValue(options.client, `(() => {
    const lens = document.querySelector('[data-testid="source-lens"]')
    const detail = window.__tylinaBenchmark.events.at(-1)?.detail
    return detail?.sourceRevision === ${selected.sourceRevision} &&
      lens?.contains(document.activeElement)
      ? true
      : null
  })()`, {
    timeoutMs: 5_000,
    description: `${options.target.id} focused structure selection Lens`
  })
  const after = await readDocumentInteractionFeedback(options.client)
  if (after.feedbackSurface !== 'lens') {
    throw new Error(
      `${options.target.id} structure Enter did not open the selection Lens`
    )
  }
  if (await readFile(options.mainFilePath, 'utf8') !== beforeSource) {
    throw new Error(`${options.target.id} structure Enter changed source`)
  }
  await dispatchKey(options.client, KEYS.Escape)
  return {
    id: `${options.target.id}:Enter`,
    target: options.target.id,
    key: 'Enter',
    kind: 'structure-enter',
    range: selected.selectedRange,
    feedbackSurface: after.feedbackSurface
  }
}

async function verifyProviderSelectionLadder(options) {
  await focusTarget(options)
  const ranges = await readSelectionLadder(options)
  assertLadderContainsStructure(ranges, options.target, options.source)
  return verifySelectionLadderInteraction(options.client, {
    expectedRanges: ranges.map((range) => ({
      startOffset: range.start.offset,
      endOffset: range.end.offset
    }))
  })
}

async function verifyPartialCopy(options) {
  const startOffset = uniqueOffset(options.source, 'Partial copy heading')
  const quoteOffset = uniqueOffset(options.source, 'Partial copy quote alpha')
  return verifyDocumentCopyInteraction(options.client, {
    startOffset,
    endOffset: quoteOffset + 'Partial copy quote'.length,
    workspaceRootPath: options.workspaceRootPath,
    mainFilePath: options.mainFilePath,
    source: options.source
  })
}

async function verifyCrossPageDrag(options) {
  const dismiss = await evaluateCdp(options.client, `(() => {
    const button = document.querySelector('[data-slides-mode-suggestion-action="never"]')
    const rect = button?.getBoundingClientRect()
    return rect?.width ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : null
  })()`)
  if (dismiss) {
    for (const type of ['mousePressed', 'mouseReleased']) {
      await options.client.send('Input.dispatchMouseEvent', { type, ...dismiss,
        button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 })
    }
  }
  const startOffset = uniqueOffset(options.source, 'Cross page anchor alpha') + 1
  const endOffset = uniqueOffset(options.source, 'Cross page focus omega') +
    'Cross page focus'.length
  const points = await readCrossPagePoints(options, startOffset, endOffset)
  if (points.anchor.pageIndex === points.focus.pageIndex) {
    throw new Error('Cross-page selection fixture rendered both endpoints on one page')
  }
  if (options.reverse) [points.anchor, points.focus] = [points.focus, points.anchor]
  await scrollPointIntoView(options.client, points.anchor)
  const anchor = await readClientPoint(options.client, points.anchor)
  await options.client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: anchor.x,
    y: anchor.y,
    button: 'left',
    buttons: 1,
    clickCount: 1
  })
  if (options.autoScroll) await dragScrollToPoint(options.client, points.focus, options.reverse ? 'up' : 'down')
  else await scrollPointIntoView(options.client, points.focus)
  const focus = await readClientPoint(options.client, points.focus)
  await options.client.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: focus.x,
    y: focus.y,
    button: 'left',
    buttons: 1
  })
  await delay(32)
  await options.client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: focus.x,
    y: focus.y,
    button: 'left',
    buttons: 0,
    clickCount: 1
  })
  const state = await waitForCdpValue(options.client, `(() => {
    const detail = window.__tylinaBenchmark.events.at(-1)?.detail
    const range = detail?.selectedSourceRange
    return range?.start.offset === ${startOffset} &&
      range?.end.offset === ${endOffset} &&
      detail.selectedRenderedSelectionBoxes.some(
        (box) => box.pageIndex === ${points.anchor.pageIndex}
      ) &&
      detail.selectedRenderedSelectionBoxes.some(
        (box) => box.pageIndex === ${points.focus.pageIndex}
      )
      ? {
          start: range.start.offset,
          end: range.end.offset,
          pages: [...new Set(
            detail.selectedRenderedSelectionBoxes.map((box) => box.pageIndex)
          )]
        }
      : null
  })()`, {
    timeoutMs: 5_000,
    description: 'cross-page pointer selection with visible boxes on both pages'
  })
  if (options.autoScroll) await assertDragScrollStopped(options.client)
  return state
}

async function focusTarget(options) {
  const markerOffset = uniqueOffset(options.source, options.target.marker)
  await focusFixtureEditTarget(options.client, {
    markerOffset,
    markerLength: options.target.marker.length,
    workspaceRootPath: options.workspaceRootPath,
    mainFilePath: options.mainFilePath,
    source: options.source
  })
  const state = await readDocumentInteractionFeedback(options.client)
  assertDocumentInteractionFeedback(state, `${options.target.id} initial focus`)
  return state
}

async function selectStructureTarget(options) {
  await focusTarget(options)
  const ranges = await readSelectionLadder(options)
  const expected = ranges.find((range) => rangeContainsStructure(
    range,
    options.target,
    options.source
  ))
  if (!expected) {
    throw new Error(`${options.target.id} has no provider structure range`)
  }
  for (const range of ranges) {
    const before = await readDocumentInteractionFeedback(options.client)
    await dispatchSelectionLadderShortcut(options.client, 'expand')
    const after = await waitForDocumentInteractionFeedback(options.client, {
      // Geometry can settle before the asynchronous selection query completes.
      previousSelectedRange: before.selectedRange,
      description: `${options.target.id} structure selection expansion`
    })
    if (
      after.selectedRange[0] !== range.start.offset ||
      after.selectedRange[1] !== range.end.offset
    ) {
      throw new Error(
        `${options.target.id} ladder diverged from provider: ` +
        JSON.stringify({ expected: range, after })
      )
    }
    if (range === expected) return after
  }
  throw new Error(`${options.target.id} structure range was not reached`)
}

async function readSelectionLadder(options) {
  const markerOffset = uniqueOffset(options.source, options.target.marker) + 1
  const ranges = await evaluateCdp(options.client, `(async () => {
    const api = window.tylina?.documentIntelligence
    const detail = window.__tylinaBenchmark.events.at(-1)?.detail
    if (!api || !detail) return null
    const mainFilePath = ${JSON.stringify(options.mainFilePath)}
    return api.selectionLadderForSourceRange({
      workspace: {
        rootPath: ${JSON.stringify(options.workspaceRootPath)},
        mainFilePath,
        rootAccess: 'filesystem',
        filePaths: [mainFilePath],
        files: {
          [mainFilePath]: {
            path: mainFilePath,
            contents: ${JSON.stringify(options.source)}
          }
        },
        resources: {},
        sourceRevision: detail.sourceRevision,
        renderGeneration: detail.renderGeneration
      },
      filePath: mainFilePath,
      startOffset: ${markerOffset},
      endOffset: ${markerOffset}
    })
  })()`)
  if (!Array.isArray(ranges) || ranges.length === 0) {
    throw new Error(`${options.target.id} returned no selection ladder`)
  }
  return ranges
}

function assertLadderContainsStructure(ranges, entry, source) {
  if (!ranges.some((range) => rangeContainsStructure(range, entry, source))) {
    throw new Error(
      `${entry.id} selection ladder omitted its complete structure: ` +
      JSON.stringify(ranges)
    )
  }
}

function rangeContainsStructure(range, entry, source) {
  const selectedSource = source.slice(range.start.offset, range.end.offset)
  return entry.requiredFragments.every((fragment) => selectedSource.includes(fragment))
}

async function waitForCanonicalChange(client, {
  previousRevision,
  previousEventCount,
  previousSource,
  mainFilePath,
  description
}) {
  const deadline = Date.now() + 15_000
  let lastState = null
  let lastSource = previousSource
  let stableSignature = null
  let stableSince = 0
  while (Date.now() < deadline) {
    lastState = await readDocumentInteractionFeedback(client)
    lastSource = await readFile(mainFilePath, 'utf8')
    if (
      lastState.sourceRevision > previousRevision &&
      lastState.compileStatus === 'success' &&
      !lastState.compileError &&
      lastState.feedbackVisible &&
      lastState.feedbackOwned &&
      lastSource !== previousSource
    ) {
      const signature = stableCanonicalSignature(lastState, lastSource)
      if (signature !== stableSignature) {
        stableSignature = signature
        stableSince = Date.now()
      } else if (Date.now() - stableSince >= 250) {
        assertPreviewIdentity(lastState, description)
        await assertNoCompileFailureSince(
          client,
          previousEventCount,
          description
        )
        await assertRevisionOrder(client, description)
        return { state: lastState, source: lastSource }
      }
    } else {
      stableSignature = null
      stableSince = 0
    }
    await delay(20)
  }
  throw new Error(
    `${description} did not produce a compilable canonical edit: ` +
    JSON.stringify({ lastState, sourceChanged: lastSource !== previousSource })
  )
}

async function undoCanonicalChange(client, {
  applied,
  originalSource,
  mainFilePath,
  description
}) {
  await dispatchKey(client, KEYS.Undo)
  const deadline = Date.now() + 15_000
  let lastState = null
  let lastSource = applied.source
  let stableSignature = null
  let stableSince = 0
  while (Date.now() < deadline) {
    lastState = await readDocumentInteractionFeedback(client)
    lastSource = await readFile(mainFilePath, 'utf8')
    if (
      lastState.sourceRevision > applied.state.sourceRevision &&
      lastState.compileStatus === 'success' &&
      !lastState.compileError &&
      lastState.feedbackVisible &&
      lastState.feedbackOwned &&
      lastSource === originalSource
    ) {
      const signature = stableCanonicalSignature(lastState, lastSource)
      if (signature !== stableSignature) {
        stableSignature = signature
        stableSince = Date.now()
      } else if (Date.now() - stableSince >= 250) {
        assertPreviewIdentity(lastState, `${description} Undo`)
        await assertNoCompileFailureSince(
          client,
          applied.state.eventCount,
          `${description} Undo`
        )
        await assertRevisionOrder(client, `${description} Undo`)
        return lastState
      }
    } else {
      stableSignature = null
      stableSince = 0
    }
    await delay(20)
  }
  throw new Error(
    `${description} one-step Undo did not restore exact source: ` +
    JSON.stringify({
      lastState,
      sourceLength: lastSource.length,
      firstDifferenceOffset: firstDifferenceOffset(lastSource, originalSource)
    })
  )
}

function stableCanonicalSignature(state, source) {
  return [
    state.sourceRevision,
    state.previewSourceRevision,
    state.compileInputVariant,
    state.logicalSignature,
    source
  ].join('\u001f')
}

async function assertNoCompileFailureSince(client, eventCount, label) {
  const failure = await evaluateCdp(client, `(() => {
    const events = window.__tylinaBenchmark?.events ?? []
    for (let index = ${eventCount}; index < events.length; index += 1) {
      const detail = events[index]?.detail
      if (detail?.compileStatus === 'error' || detail?.compileError) {
        return {
          index,
          sourceRevision: detail.sourceRevision,
          compileError: detail.compileError ?? null
        }
      }
    }
    return null
  })()`)
  if (failure) {
    throw new Error(
      `${label} exposed a compile failure: ${JSON.stringify(failure)}`
    )
  }
}

function assertPreviewIdentity(state, label) {
  const expectedPreviewRevision = state.sourceRevision +
    (state.compileInputVariant === 'canonical' ? 0 : 1)
  if (state.previewSourceRevision !== expectedPreviewRevision) {
    throw new Error(`${label} exposed stale preview identity: ${JSON.stringify(state)}`)
  }
}

async function assertRevisionOrder(client, label) {
  const violation = await evaluateCdp(client, `(() => {
    const events = window.__tylinaBenchmark?.events ?? []
    for (let index = 1; index < events.length; index += 1) {
      const previous = events[index - 1]?.detail?.sourceRevision
      const current = events[index]?.detail?.sourceRevision
      if (current < previous) return { index, previous, current }
    }
    return null
  })()`)
  if (violation) {
    throw new Error(`${label} reordered canonical revisions: ${JSON.stringify(violation)}`)
  }
}

async function dismissDraftSurface(client, state) {
  if (state.feedbackSurface === 'document') return
  await dispatchKey(client, KEYS.Escape)
  await delay(20)
}

async function dispatchSelectionLadderShortcut(client, action) {
  const expand = action === 'expand'
  const mac = process.platform === 'darwin'
  await dispatchKey(client, {
    key: mac
      ? expand ? 'ArrowUp' : 'ArrowDown'
      : expand ? 'ArrowRight' : 'ArrowLeft',
    code: mac
      ? expand ? 'ArrowUp' : 'ArrowDown'
      : expand ? 'ArrowRight' : 'ArrowLeft',
    windowsVirtualKeyCode: mac
      ? expand ? 38 : 40
      : expand ? 39 : 37,
    modifiers: mac ? 2 | 4 : 1 | 2 | 8
  })
}

async function readCrossPagePoints(options, startOffset, endOffset) {
  const points = await evaluateCdp(options.client, `(async () => {
    const api = window.tylina?.documentIntelligence
    const detail = window.__tylinaBenchmark.events.at(-1)?.detail
    if (!api || !detail) return null
    const mainFilePath = ${JSON.stringify(options.mainFilePath)}
    const workspace = {
      rootPath: ${JSON.stringify(options.workspaceRootPath)},
      mainFilePath,
      rootAccess: 'filesystem',
      filePaths: [mainFilePath],
      files: {
        [mainFilePath]: {
          path: mainFilePath,
          contents: ${JSON.stringify(options.source)}
        }
      },
      resources: {},
      sourceRevision: detail.sourceRevision,
      renderGeneration: detail.renderGeneration
    }
    const readPoint = async (offset) => {
      const positions = await api.renderedPositionsForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset
      })
      const position = positions.find((candidate) => candidate.kind === 'text') ??
        positions[0]
      return position && {
        pageIndex: position.pageIndex,
        pagePoint: {
          x: position.x,
          y: position.y - position.height / 2
        }
      }
    }
    const anchor = await readPoint(${startOffset})
    const focus = await readPoint(${endOffset})
    return anchor && focus ? { anchor, focus } : null
  })()`)
  if (!points) throw new Error('Cross-page selection endpoints have no provider geometry')
  return points
}

function scrollPointIntoView(client, point) {
  return waitForCdpValue(client, `(async () => {
    const element = document.querySelector(
      '.typstPage[data-page-index="${point.pageIndex}"]'
    )
    if (!(element instanceof HTMLElement)) return null
    element.scrollIntoView({ block: 'center', inline: 'center' })
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve))
    )
    const rect = element.getBoundingClientRect()
    return rect.width && rect.height ? true : null
  })()`, {
    timeoutMs: 5_000,
    description: `mounted Document page ${point.pageIndex}`
  })
}

function readClientPoint(client, point) {
  return waitForCdpValue(client, `(() => {
    const detail = window.__tylinaBenchmark.events.at(-1)?.detail
    const page = detail?.pageMetadata?.find(
      (candidate) => candidate.pageIndex === ${point.pageIndex}
    )
    const element = document.querySelector(
      '.typstPage[data-page-index="${point.pageIndex}"]'
    )
    if (!page || !(element instanceof HTMLElement)) return null
    const rect = element.getBoundingClientRect()
    if (!rect.width || !rect.height) return null
    const x = rect.left + (${point.pagePoint.x} / page.pageSize.width) * rect.width
    const y = rect.top + (${point.pagePoint.y} / page.pageSize.height) * rect.height
    return x >= 0 && x <= window.innerWidth && y >= 0 && y <= window.innerHeight
      ? { x, y }
      : null
  })()`, {
    timeoutMs: 5_000,
    description: `visible Document point on page ${point.pageIndex}`
  })
}

function operationResult(options, before, after, kind) {
  return {
    id: `${options.target.id}:${options.keyName}`,
    target: options.target.id,
    key: options.keyName,
    kind,
    rangeBefore: before.selectedRange,
    rangeAfter: after.selectedRange,
    feedbackSurface: after.feedbackSurface
  }
}

function createConsistencyRecord(result) {
  return {
    operationResults: result.operationResults,
    structureRanges: result.structureResults.map((entry) => ({
      id: entry.id,
      expectedRanges: entry.ladder.expectedRanges
    })),
    partialCopy: result.partialCopy,
    crossPageDrag: result.crossPageDrag,
    deepNestedIme: result.deepNestedIme,
    sourceLensNativeInput: result.sourceLensNativeInput,
    crossPageKeyboard: result.crossPageKeyboard,
    longPreamble: result.longPreamble && {
      target: result.longPreamble.target,
      cancelRange: result.longPreamble.cancelRange,
      exitRange: result.longPreamble.exitRange
    }
  }
}

function target(id, marker) {
  return Object.freeze({ id, marker })
}

function structureTarget(id, marker, requiredFragments) {
  return Object.freeze({ id, marker, requiredFragments: Object.freeze(requiredFragments) })
}

function uniqueOffset(source, marker) {
  const first = source.indexOf(marker)
  const second = source.indexOf(marker, first + 1)
  if (first < 0 || second >= 0) {
    throw new Error(`Matrix marker must occur exactly once: ${marker}`)
  }
  return first
}

function firstDifferenceOffset(left, right) {
  const end = Math.min(left.length, right.length)
  for (let offset = 0; offset < end; offset += 1) {
    if (left[offset] !== right[offset]) return offset
  }
  return left.length === right.length ? -1 : end
}

function key(keyValue, windowsVirtualKeyCode, modifiers = 0, code = keyValue) {
  return { key: keyValue, code, windowsVirtualKeyCode, modifiers }
}
