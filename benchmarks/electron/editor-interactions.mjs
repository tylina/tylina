import {
  delay,
  evaluateCdp,
  waitForCdpValue
} from './cdp-client.mjs'

export async function measurePointerDragSelection(
  client,
  {
    moveCount = 24,
    moveIntervalMs = 0,
    releaseDelayMs = 0
  } = {}
) {
  await waitForCdpValue(
    client,
    `(() => {
      const caret = document.querySelector(
        '[data-testid="source-caret"][data-primary="true"]'
      )
      return Boolean(caret?.closest('article.typstPage'))
    })()`,
    {
      timeoutMs: 3_000,
      description: 'the primary rendered caret before pointer drag'
    }
  )
  const geometry = await readPointerDragGeometry(client)
  const traceLabel = moveIntervalMs > 0
    ? 'paced'
    : moveCount === 1
      ? 'single-move'
      : 'burst'
  await beginAction(client, traceLabel)
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: geometry.startX,
    y: geometry.y,
    button: 'left',
    buttons: 1,
    clickCount: 1
  })
  const dispatchMove = (index) => {
    const progress = (index + 1) / moveCount
    return client.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: geometry.startX + ((geometry.endX - geometry.startX) * progress),
      y: geometry.y,
      button: 'left',
      buttons: 1
    })
  }
  if (moveIntervalMs > 0) {
    for (let index = 0; index < moveCount; index += 1) {
      await dispatchMove(index)
      if (index + 1 < moveCount) await delay(moveIntervalMs)
    }
  } else {
    await Promise.all(Array.from({ length: moveCount }, (_, index) => dispatchMove(index)))
  }
  if (releaseDelayMs > 0) await delay(releaseDelayMs)
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: geometry.endX,
    y: geometry.y,
    button: 'left',
    buttons: 0,
    clickCount: 1
  })
  await waitForNonCollapsedSelection(client)
  await waitForSelectionBoxes(client)
  await delay(75)
  const result = await readSelectionResult(client)
  return {
    ...result,
    ...createPointerDragLatency(result),
    dispatchedMoves: moveCount
  }
}

export async function restorePointerDragSelection(client, {
  baseCaretOffset,
  selectedStartOffset,
  selectedEndOffset
}) {
  let caretOffset = await collapseSelection(
    client,
    Math.abs(selectedStartOffset - baseCaretOffset) <=
      Math.abs(selectedEndOffset - baseCaretOffset)
      ? {
          key: 'ArrowLeft',
          code: 'ArrowLeft',
          windowsVirtualKeyCode: 37
        }
      : {
          key: 'ArrowRight',
          code: 'ArrowRight',
          windowsVirtualKeyCode: 39
        }
  )
  const visitedOffsets = new Set()
  for (let step = 0; step < 64 && caretOffset !== baseCaretOffset; step += 1) {
    if (visitedOffsets.has(caretOffset)) break
    visitedOffsets.add(caretOffset)
    const previousOffset = caretOffset
    const key = caretOffset < baseCaretOffset
      ? {
          key: 'ArrowRight',
          code: 'ArrowRight',
          windowsVirtualKeyCode: 39
        }
      : {
          key: 'ArrowLeft',
          code: 'ArrowLeft',
          windowsVirtualKeyCode: 37
        }
    await dispatchKey(client, key)
    caretOffset = await waitForCdpValue(
      client,
      `(() => {
        const range = window.__tylinaBenchmark.events.at(-1)
          ?.detail?.selectedSourceRange
        return range &&
          range.start.offset === range.end.offset &&
          range.start.offset !== ${previousOffset}
          ? range.start.offset
          : null
      })()`,
      {
        timeoutMs: 1_000,
        description: 'the benchmark caret returning to its exact source offset'
      }
    )
  }
  if (caretOffset !== baseCaretOffset) {
    throw new Error(
      `Pointer selection moved the caret from ${baseCaretOffset} to ${caretOffset}`
    )
  }
  await waitForCdpValue(
    client,
    `(() => {
      const detail = window.__tylinaBenchmark.events.at(-1)?.detail
      const range = detail?.selectedSourceRange
      const caret = document.querySelector(
        '[data-testid="source-caret"][data-primary="true"]'
      )
      return Boolean(
        range &&
        range.start.offset === ${baseCaretOffset} &&
        range.end.offset === ${baseCaretOffset} &&
        detail.selectedRenderedPositions.length > 0 &&
        caret?.dataset.mappingPending !== 'true'
      )
    })()`,
    {
      timeoutMs: 3_000,
      description: 'settled rendered caret after pointer selection restoration'
    }
  )
}

export function createPointerDragLatency({
  pointerEvents,
  firstRangeAt,
  settledRangeAt,
  boxesAt
}) {
  const pointerDown = findPointerEvent(pointerEvents, 'pointerdown', 'start')
  const pointerDownEnd = findPointerEvent(pointerEvents, 'pointerdown', 'end')
  const firstMove = findPointerEvent(pointerEvents, 'pointermove', 'start')
  const firstMoveEnd = findPointerEvent(pointerEvents, 'pointermove', 'end')
  const lastMoveEnd = pointerEvents.findLast(
    (event) => event.type === 'pointermove' && event.phase === 'end'
  )
  const pointerUp = pointerEvents.findLast(
    (event) => event.type === 'pointerup' && event.phase === 'start'
  )
  const pointerUpEnd = pointerEvents.findLast(
    (event) => event.type === 'pointerup' && event.phase === 'end'
  )
  if (
    !pointerDown ||
    !pointerDownEnd ||
    !firstMove ||
    !firstMoveEnd ||
    !lastMoveEnd ||
    !pointerUp ||
    !pointerUpEnd
  ) {
    throw new Error('Pointer drag benchmark did not observe a complete pointer gesture')
  }
  return {
    pointerDispatchMs: pointerUp.t - pointerDown.t,
    pointerDownHandlerMs: pointerDownEnd.t - pointerDown.t,
    firstMoveHandlerMs: firstMoveEnd.t - firstMove.t,
    pointerUpHandlerMs: pointerUpEnd.t - pointerUp.t,
    pointerDownToFirstMoveGapMs: firstMove.t - pointerDownEnd.t,
    lastMoveToPointerUpGapMs: pointerUp.t - lastMoveEnd.t,
    firstRangeAfterMoveMs: firstRangeAt - firstMove.t,
    settledRangeAfterLastMoveMs: settledRangeAt - lastMoveEnd.t,
    boxesAfterLastMoveMs: boxesAt - lastMoveEnd.t
  }
}

function findPointerEvent(pointerEvents, type, phase) {
  return pointerEvents.find(
    (event) => event.type === type && event.phase === phase
  )
}

async function beginAction(client, traceLabel) {
  await evaluateCdp(client, `(() => {
    const state = window.__tylinaBenchmark
    const latest = state.events.at(-1)?.detail
    if (!latest) throw new Error('Benchmark instrumentation has no editor state')
    state.events.length = 0
    state.mutations.length = 0
    state.actionStartedAt = performance.now()
    state.baseRevision = latest.sourceRevision
    state.baseGeneration = latest.renderGeneration
    state.baseCaretOffset =
      latest.selectedSourceRange?.start.offset === latest.selectedSourceRange?.end.offset
        ? latest.selectedSourceRange.start.offset
        : null
    state.pointerEvents.length = 0
    state.collectPointerEvents = true
    state.pointerActionId += 1
    state.pointerActionLabel = ${JSON.stringify(traceLabel)}
    state.pointerEventSequence = 0
    state.activePointerEventIds = {}
    performance.mark(
      \`tylina:pointer:\${state.pointerActionLabel}:\` +
      \`\${state.pointerActionId}:action:start\`
    )
    if (window.__tylinaIncrementalSvgPerformanceSamples) {
      window.__tylinaIncrementalSvgPerformanceSamples.length = 0
    }
    if (window.__tylinaDocumentFeedbackPerformanceSamples) {
      window.__tylinaDocumentFeedbackPerformanceSamples.length = 0
    }
    if (window.__tylinaDocumentInteractionPerformanceSamples) {
      window.__tylinaDocumentInteractionPerformanceSamples.length = 0
    }
    return true
  })()`)
}

async function waitForNonCollapsedSelection(client) {
  await waitForCdpValue(
    client,
    `(() => window.__tylinaBenchmark.events.some(({ detail }) => {
      const range = detail.selectedSourceRange
      return range && range.start.offset !== range.end.offset
    }))()`,
    { description: 'pointer drag selection range' }
  )
}

async function waitForSelectionBoxes(client) {
  await waitForCdpValue(
    client,
    `(() => window.__tylinaBenchmark.events.some(
      ({ detail }) => detail.selectedRenderedSelectionBoxes.length > 0
    ))()`,
    { timeoutMs: 3_000, description: 'rendered pointer selection boxes' }
  ).catch(async (error) => {
    const diagnostic = await readSelectionDiagnostic(client)
    throw new Error(
      `${error instanceof Error ? error.message : String(error)}\n` +
      `Pointer selection state trace:\n${JSON.stringify(diagnostic, null, 2)}`
    )
  })
}

async function readSelectionResult(client) {
  return evaluateCdp(client, `(() => {
    const state = window.__tylinaBenchmark
    const rangeEvents = state.events.filter(({ detail }) => {
      const range = detail.selectedSourceRange
      return range && range.start.offset !== range.end.offset
    })
    const boxesEvents = state.events.filter(
      ({ detail }) => detail.selectedRenderedSelectionBoxes.length > 0
    )
    const firstRangeEvent = rangeEvents[0]
    const settledRangeEvent = rangeEvents.at(-1)
    const boxesEvent = boxesEvents.at(-1)
    const interactionSamples =
      window.__tylinaDocumentInteractionPerformanceSamples ?? []
    const selectionDispatches = interactionSamples.filter(
      (sample) => sample.phase === 'drag-selection-dispatch'
    )
    if (selectionDispatches.length === 0) {
      throw new Error('Pointer drag profiling did not observe a selection dispatch')
    }
    const interactionPhases = {}
    const interactionPhaseCounts = {}
    for (const sample of interactionSamples) {
      interactionPhases[sample.phase] =
        (interactionPhases[sample.phase] ?? 0) + sample.durationMs
      interactionPhaseCounts[sample.phase] =
        (interactionPhaseCounts[sample.phase] ?? 0) + 1
    }
    const firstSelectionDispatch = selectionDispatches[0]
    const settledSelectionDispatch = selectionDispatches.findLast(
      (sample) => sample.observedAt <= settledRangeEvent.t
    )
    if (!settledSelectionDispatch) {
      throw new Error('Pointer drag profiling could not match the settled selection dispatch')
    }
    state.collectPointerEvents = false
    performance.mark(
      \`tylina:pointer:\${state.pointerActionLabel}:\` +
      \`\${state.pointerActionId}:action:settled\`
    )
    return {
      baseCaretOffset: state.baseCaretOffset,
      selectedStartOffset: settledRangeEvent.detail.selectedSourceRange.start.offset,
      selectedEndOffset: settledRangeEvent.detail.selectedSourceRange.end.offset,
      rangeMs: firstRangeEvent.t - state.actionStartedAt,
      settledRangeMs: settledRangeEvent.t - state.actionStartedAt,
      boxesMs: boxesEvent.t - state.actionStartedAt,
      firstRangeAt: firstRangeEvent.t,
      settledRangeAt: settledRangeEvent.t,
      boxesAt: boxesEvent.t,
      firstStateCommitAfterDispatchMs:
        firstRangeEvent.t - firstSelectionDispatch.observedAt,
      settledStateCommitAfterDispatchMs:
        settledRangeEvent.t - settledSelectionDispatch.observedAt,
      boxesAfterSettledRangeMs: boxesEvent.t - settledRangeEvent.t,
      interactionPhases,
      interactionPhaseCounts,
      pointerEvents: [...state.pointerEvents],
      sourceSpan: Math.abs(
        settledRangeEvent.detail.selectedSourceRange.end.offset -
        settledRangeEvent.detail.selectedSourceRange.start.offset
      ),
      boxCount: boxesEvent.detail.selectedRenderedSelectionBoxes.length
    }
  })()`)
}

async function collapseSelection(client, key) {
  await dispatchKey(client, key)
  await waitForCdpValue(
    client,
    `(() => {
      const range = window.__tylinaBenchmark.events.at(-1)
        ?.detail?.selectedSourceRange
      return Boolean(range && range.start.offset === range.end.offset)
    })()`,
    { description: 'collapsed pointer selection after measurement' }
  )
  return evaluateCdp(
    client,
    `window.__tylinaBenchmark.events.at(-1)?.detail?.selectedSourceRange?.start.offset`
  )
}

async function readPointerDragGeometry(client) {
  return evaluateCdp(client, `(() => {
    const caret = document.querySelector(
      '[data-testid="source-caret"][data-primary="true"]'
    )
    const page = caret?.closest('article.typstPage')
    if (!caret || !page) {
      throw new Error('Cannot locate the primary Document caret and its page')
    }
    const caretRect = caret.getBoundingClientRect()
    const pageRect = page.getBoundingClientRect()
    const startX = Math.min(pageRect.right - 8, Math.max(pageRect.left + 8, caretRect.left + 1))
    const leftRoom = startX - pageRect.left - 20
    const rightRoom = pageRect.right - startX - 20
    const direction = rightRoom >= 56 ? 'right' : 'left'
    const available = direction === 'left' ? leftRoom : rightRoom
    const distance = Math.min(160, Math.max(56, available))
    return {
      startX,
      endX: startX + (direction === 'left' ? -distance : distance),
      y: Math.min(
        pageRect.bottom - 8,
        Math.max(pageRect.top + 8, caretRect.top + (caretRect.height / 2))
      ),
      direction
    }
  })()`)
}

async function readSelectionDiagnostic(client) {
  return evaluateCdp(client, `(() => ({
    events: window.__tylinaBenchmark.events.map(({ t, detail }) => ({
      elapsedMs: t - window.__tylinaBenchmark.actionStartedAt,
      sourceRevision: detail.sourceRevision,
      renderGeneration: detail.renderGeneration,
      compileStatus: detail.compileStatus,
      activeEditingSurface: detail.activeEditingSurface,
      selectedRange: detail.selectedSourceRange && [
        detail.selectedSourceRange.start.offset,
        detail.selectedSourceRange.end.offset
      ],
      renderedPositions: detail.selectedRenderedPositions.length,
      renderedSelectionBoxes: detail.selectedRenderedSelectionBoxes.length
    }))
  }))()`)
}

async function dispatchKey(
  client,
  { key, code, windowsVirtualKeyCode, modifiers = 0 }
) {
  await client.send('Input.dispatchKeyEvent', {
    type: 'rawKeyDown',
    key,
    code,
    windowsVirtualKeyCode,
    nativeVirtualKeyCode: windowsVirtualKeyCode,
    modifiers
  })
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key,
    code,
    windowsVirtualKeyCode,
    nativeVirtualKeyCode: windowsVirtualKeyCode,
    modifiers
  })
}
