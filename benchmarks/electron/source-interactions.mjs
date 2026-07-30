import {
  delay,
  evaluateCdp,
  waitForCdpValue
} from './cdp-client.mjs'

export async function measureSourceEdit(
  client,
  dispatchInput,
  {
    expectedCaretDelta,
    expectedSelectionDelta,
    expectedRevisionDelta = 1,
    traceLabel
  }
) {
  await beginAction(client, { expectedRevisionDelta, traceLabel })
  try {
    await dispatchInput()
    await waitForSuccessfulSourceAction(client, {
      actionKind: 'canonical',
      expectedRevisionDelta
    }).catch(async (error) => {
      const diagnostic = await readSelectionDiagnostic(client)
      throw new Error(
        `${error instanceof Error ? error.message : String(error)}\n` +
        `Source action trace:\n${JSON.stringify(diagnostic, null, 2)}`
      )
    })
    const result = await collectSourceActionResult(client, {
      actionKind: 'canonical',
      expectedRevisionDelta
    })
    assertSourceActionResult(result, {
      expectedCaretDelta,
      expectedSelectionDelta,
      expectedRevisionDelta
    })
    return result
  } finally {
    await endSourceAction(client)
  }
}

export async function measureSourceDraft(
  client,
  dispatchInput,
  {
    expectedCaretDelta,
    expectedSelectionDelta,
    traceLabel,
    requireFeedback = true
  }
) {
  await beginAction(client, {
    expectedPreviewRevisionDelta: 1,
    traceLabel
  })
  try {
    await dispatchInput()
    await waitForSuccessfulSourceAction(client, {
      actionKind: 'draft',
      expectedRevisionDelta: 0
    })
    const result = await collectSourceActionResult(client, {
      actionKind: 'draft',
      expectedRevisionDelta: 0,
      requireFeedback
    })
    assertSourceActionResult(result, {
      expectedCaretDelta,
      expectedSelectionDelta,
      expectedRevisionDelta: 0
    })
    return result
  } finally {
    await endSourceAction(client)
  }
}

export function assertSourceActionResult(
  result,
  {
    expectedCaretDelta,
    expectedSelectionDelta,
    expectedRevisionDelta
  }
) {
  const selectionDelta = expectedSelectionDelta ?? (
    Number.isFinite(expectedCaretDelta)
      ? { start: expectedCaretDelta, end: expectedCaretDelta }
      : null
  )
  if (!selectionDelta) {
    throw new Error('Source action must declare its expected selection')
  }
  if (
    Number.isFinite(expectedCaretDelta) &&
    result.baseSelectionStartOffset !== result.baseSelectionEndOffset
  ) {
    throw new Error(
      'Caret-delta assertions require a collapsed selection before the action'
    )
  }
  const expectedStart = result.baseSelectionStartOffset + selectionDelta.start
  const expectedEnd = result.baseSelectionStartOffset + selectionDelta.end
  if (
    result.finalSelectionStartOffset !== expectedStart ||
    result.finalSelectionEndOffset !== expectedEnd
  ) {
    throw new Error(
      `Document action moved selection ` +
      `[${result.baseSelectionStartOffset}, ${result.baseSelectionEndOffset}] to ` +
      `[${result.finalSelectionStartOffset}, ${result.finalSelectionEndOffset}]; ` +
      `expected [${expectedStart}, ${expectedEnd}]`
    )
  }
  if (result.finalRevision !== result.baseRevision + expectedRevisionDelta) {
    throw new Error(
      `Document action advanced revision ${result.baseRevision} to ` +
      `${result.finalRevision}; expected delta ${expectedRevisionDelta}`
    )
  }
  if (
    expectedRevisionDelta > 0 &&
    result.finalObservedPreviewSourceRevision !== result.finalRevision
  ) {
    throw new Error(
      `Document action settled canonical revision ${result.finalRevision} with ` +
      `preview revision ${result.finalObservedPreviewSourceRevision}`
    )
  }
  if (result.lateStalePreviewStateEvents !== 0) {
    throw new Error(
      `Document action published ${result.lateStalePreviewStateEvents} stale ` +
      'preview state events after the final preview'
    )
  }
}

async function waitForSuccessfulSourceAction(
  client,
  {
    actionKind,
    expectedRevisionDelta
  }
) {
  await waitForCdpValue(
    client,
    `(() => {
      const state = window.__tylinaBenchmark
      const actionKind = ${JSON.stringify(actionKind)}
      const targetRevision = state.baseRevision + ${expectedRevisionDelta}
      const targetPreviewRevision =
        state.baseRevision + (actionKind === 'draft' ? 1 : ${expectedRevisionDelta})
      return state.events.some(({ detail }) =>
        (
          actionKind === 'draft'
            ? detail.sourceRevision === state.baseRevision
            : detail.sourceRevision >= targetRevision
        ) &&
        (
          actionKind === 'draft'
            ? detail.previewSourceRevision === targetPreviewRevision
            : detail.previewSourceRevision >= targetPreviewRevision
        ) &&
        detail.previewRenderGeneration > state.baseGeneration &&
        detail.compileStatus === 'success'
      )
    })()`,
    {
      timeoutMs: 15_000,
      description: actionKind === 'draft'
        ? 'the successful composition draft preview'
        : 'the final successful incremental preview'
    }
  )
  await waitForCdpValue(
    client,
    `(() => {
      const state = window.__tylinaBenchmark
      const actionKind = ${JSON.stringify(actionKind)}
      const targetRevision = state.baseRevision + ${expectedRevisionDelta}
      const targetPreviewRevision =
        state.baseRevision + (actionKind === 'draft' ? 1 : ${expectedRevisionDelta})
      return state.events.some(({ detail }) =>
        (
          actionKind === 'draft'
            ? detail.sourceRevision === state.baseRevision
            : detail.sourceRevision >= targetRevision
        ) &&
        (
          actionKind === 'draft'
            ? detail.previewSourceRevision === targetPreviewRevision
            : detail.previewSourceRevision >= targetPreviewRevision
        ) &&
        detail.previewRenderGeneration > state.baseGeneration &&
        detail.compileStatus === 'success' &&
        detail.selectedRenderedPositions.length > 0
      )
    })()`,
    {
      timeoutMs: 3_000,
      description: 'provider-backed rendered caret feedback'
    }
  ).catch(() => false)
  await delay(25)
}

async function collectSourceActionResult(
  client,
  {
    actionKind,
    expectedRevisionDelta,
    requireFeedback = true
  }
) {
  return evaluateCdp(client, `(() => {
    const state = window.__tylinaBenchmark
    const actionKind = ${JSON.stringify(actionKind)}
    const targetRevision = state.baseRevision + ${expectedRevisionDelta}
    const targetPreviewRevision =
      state.baseRevision + (actionKind === 'draft' ? 1 : ${expectedRevisionDelta})
    const relevant = state.events.filter(({ detail }) =>
      actionKind === 'draft'
        ? (
            detail.sourceRevision === state.baseRevision &&
            detail.previewRenderGeneration > state.baseGeneration
          )
        : detail.sourceRevision > state.baseRevision
    )
    const accepted = relevant.find(({ detail }) =>
      actionKind === 'draft' || detail.sourceRevision >= targetRevision
    )
    const preview = relevant.find(({ detail }) =>
      (actionKind === 'draft' || detail.sourceRevision >= targetRevision) &&
      (
        actionKind === 'draft'
          ? detail.previewSourceRevision === targetPreviewRevision
          : detail.previewSourceRevision >= targetPreviewRevision
      ) &&
      detail.previewRenderGeneration > state.baseGeneration &&
      detail.compileStatus === 'success'
    )
    const feedback = relevant.find(({ detail }) =>
      (actionKind === 'draft' || detail.sourceRevision >= targetRevision) &&
      (
        actionKind === 'draft'
          ? detail.previewSourceRevision === targetPreviewRevision
          : detail.previewSourceRevision >= targetPreviewRevision
      ) &&
      detail.previewRenderGeneration > state.baseGeneration &&
      detail.compileStatus === 'success' &&
      detail.selectedRenderedPositions.length > 0
    ) ?? preview
    const previewEventIndex = state.events.indexOf(preview)
    const expectedPreviewRevision = targetPreviewRevision
    const retainedPreviousPreviewStateEvents = relevant.filter(({ detail }) =>
      detail.compileStatus === 'success' &&
      detail.previewKind === 'typst' &&
      (
        detail.previewSourceRevision < expectedPreviewRevision ||
        detail.previewRenderGeneration <= state.baseGeneration
      )
    ).length
    const lateStalePreviewStateEvents = state.events
      .slice(previewEventIndex + 1)
      .filter(({ detail }) =>
        detail.compileStatus === 'success' &&
        detail.previewKind === 'typst' &&
        (
          detail.previewSourceRevision < expectedPreviewRevision ||
          detail.previewRenderGeneration <= state.baseGeneration
        )
      ).length
    const svgMutations = state.mutations.filter((mutation) => mutation.touchesSvg)
    const rendererPhases = {}
    const rendererPhaseCounts = {}
    for (const sample of window.__tylinaIncrementalSvgPerformanceSamples ?? []) {
      rendererPhases[sample.phase] =
        (rendererPhases[sample.phase] ?? 0) + sample.durationMs
      rendererPhaseCounts[sample.phase] =
        (rendererPhaseCounts[sample.phase] ?? 0) + 1
    }
    const feedbackSamples =
      window.__tylinaDocumentFeedbackPerformanceSamples ?? []
    const requireFeedback = ${JSON.stringify(requireFeedback)}
    if (requireFeedback && feedbackSamples.length === 0) {
      throw new Error('Document feedback profiling did not observe the edit query')
    }
    const feedbackPhases = {}
    const feedbackPhaseCounts = {}
    for (const sample of feedbackSamples) {
      feedbackPhases[sample.phase] =
        (feedbackPhases[sample.phase] ?? 0) + sample.durationMs
      feedbackPhaseCounts[sample.phase] =
        (feedbackPhaseCounts[sample.phase] ?? 0) + 1
    }
    const feedbackQueryStartedAt = feedbackSamples.length > 0
      ? Math.min(
          ...feedbackSamples.map(
            (sample) => sample.observedAt - sample.durationMs
          )
        )
      : null
    const feedbackQueryEndedAt = feedbackSamples.length > 0
      ? Math.max(...feedbackSamples.map((sample) => sample.observedAt))
      : null
    const interactionPhases = {}
    const interactionPhaseCounts = {}
    for (
      const sample of window.__tylinaDocumentInteractionPerformanceSamples ?? []
    ) {
      interactionPhases[sample.phase] =
        (interactionPhases[sample.phase] ?? 0) + sample.durationMs
      interactionPhaseCounts[sample.phase] =
        (interactionPhaseCounts[sample.phase] ?? 0) + 1
    }
    return {
      baseRevision: state.baseRevision,
      finalRevision: Math.max(
        state.baseRevision,
        ...relevant.map(({ detail }) => detail.sourceRevision)
      ),
      finalObservedPreviewSourceRevision:
        state.events.at(-1)?.detail.previewSourceRevision ?? null,
      finalObservedPreviewRenderGeneration:
        state.events.at(-1)?.detail.previewRenderGeneration ?? null,
      retainedPreviousPreviewStateEvents,
      lateStalePreviewStateEvents,
      observedSourceRevisions: new Set(
        relevant.map(({ detail }) => detail.sourceRevision)
      ).size,
      baseSelectionStartOffset: state.baseSelectionStartOffset,
      baseSelectionEndOffset: state.baseSelectionEndOffset,
      baseCaretOffset: state.baseCaretOffset,
      finalSelectionStartOffset:
        feedback.detail.selectedSourceRange?.start.offset ?? null,
      finalSelectionEndOffset:
        feedback.detail.selectedSourceRange?.end.offset ?? null,
      finalCaretOffset:
        feedback.detail.selectedSourceRange?.start.offset ===
          feedback.detail.selectedSourceRange?.end.offset
          ? feedback.detail.selectedSourceRange.start.offset
          : null,
      canonicalAcceptMs: relevant[0].t - state.actionStartedAt,
      finalCanonicalAcceptMs: accepted.t - state.actionStartedAt,
      previewMs: preview.t - state.actionStartedAt,
      feedbackMs: feedback.t - state.actionStartedAt,
      firstSvgMutationMs: svgMutations[0]?.t - state.actionStartedAt,
      svgMutationBatches: svgMutations.length,
      renderedPositionCount: feedback.detail.selectedRenderedPositions.length,
      editorStateEvents: relevant.length,
      rendererPhases,
      rendererPhaseCounts,
      feedbackPhases,
      feedbackPhaseCounts,
      interactionPhases,
      interactionPhaseCounts,
      compileRequestSamples:
        window.__tylinaEditorCompileRequestSamples ?? [],
      feedbackQueryStartMs: feedbackQueryStartedAt === null
        ? null
        : feedbackQueryStartedAt - state.actionStartedAt,
      feedbackQueryEndMs: feedbackQueryEndedAt === null
        ? null
        : feedbackQueryEndedAt - state.actionStartedAt
    }
  })()`)
}

export async function measureKeyboardSelection(
  client,
  { onSelectionReady } = {}
) {
  await beginAction(client)
  await dispatchKey(client, {
    key: 'ArrowLeft',
    code: 'ArrowLeft',
    windowsVirtualKeyCode: 37,
    modifiers: 8
  })
  await waitForCdpValue(
    client,
    `(() => window.__tylinaBenchmark.events.some(({ detail }) => {
      const range = detail.selectedSourceRange
      return range && range.start.offset !== range.end.offset
    }))()`,
    { description: 'keyboard selection range' }
  )
  await waitForCdpValue(
    client,
    `(() => window.__tylinaBenchmark.events.some(
      ({ detail }) => detail.selectedRenderedSelectionBoxes.length > 0
    ))()`,
    { timeoutMs: 3_000, description: 'rendered selection boxes' }
  ).catch(async (error) => {
    const diagnostic = await readSelectionDiagnostic(client)
    throw new Error(
      `${error instanceof Error ? error.message : String(error)}\n` +
      `Selection state trace:\n${JSON.stringify(diagnostic, null, 2)}`
    )
  })
  const result = await evaluateCdp(client, `(() => {
    const state = window.__tylinaBenchmark
    const rangeEvent = state.events.find(({ detail }) => {
      const range = detail.selectedSourceRange
      return range && range.start.offset !== range.end.offset
    })
    const boxesEvent = state.events.find(
      ({ detail }) => detail.selectedRenderedSelectionBoxes.length > 0
    )
    const feedbackSamples =
      window.__tylinaDocumentFeedbackPerformanceSamples ?? []
    if (feedbackSamples.length === 0) {
      throw new Error('Document feedback profiling did not observe the selection query')
    }
    const feedbackPhases = {}
    const feedbackPhaseCounts = {}
    for (const sample of feedbackSamples) {
      feedbackPhases[sample.phase] =
        (feedbackPhases[sample.phase] ?? 0) + sample.durationMs
      feedbackPhaseCounts[sample.phase] =
        (feedbackPhaseCounts[sample.phase] ?? 0) + 1
    }
    const feedbackQueryStartedAt = Math.min(
      ...feedbackSamples.map((sample) => sample.observedAt - sample.durationMs)
    )
    const feedbackQueryEndedAt = Math.max(
      ...feedbackSamples.map((sample) => sample.observedAt)
    )
    return {
      baseCaretOffset: state.baseCaretOffset,
      selectedStartOffset: rangeEvent.detail.selectedSourceRange.start.offset,
      selectedEndOffset: rangeEvent.detail.selectedSourceRange.end.offset,
      rangeMs: rangeEvent.t - state.actionStartedAt,
      boxesMs: boxesEvent.t - state.actionStartedAt,
      sourceSpan: Math.abs(
        rangeEvent.detail.selectedSourceRange.end.offset -
        rangeEvent.detail.selectedSourceRange.start.offset
      ),
      boxCount: boxesEvent.detail.selectedRenderedSelectionBoxes.length,
      feedbackPhases,
      feedbackPhaseCounts,
      feedbackQueryStartMs: feedbackQueryStartedAt - state.actionStartedAt,
      feedbackQueryEndMs: feedbackQueryEndedAt - state.actionStartedAt
    }
  })()`)
  if (onSelectionReady) await onSelectionReady()
  await dispatchKey(client, {
    key: 'ArrowRight',
    code: 'ArrowRight',
    windowsVirtualKeyCode: 39
  })
  await waitForCdpValue(
    client,
    `(() => {
      const range = window.__tylinaBenchmark.events.at(-1)
        ?.detail?.selectedSourceRange
      return Boolean(range && range.start.offset === range.end.offset)
    })()`,
    { description: 'collapsed selection after measurement' }
  )
  const restoredCaretOffset = await evaluateCdp(
    client,
    `window.__tylinaBenchmark.events.at(-1)?.detail?.selectedSourceRange?.start.offset`
  )
  if (restoredCaretOffset !== result.baseCaretOffset) {
    throw new Error(
      `Selection measurement moved the caret from ${result.baseCaretOffset} ` +
      `to ${restoredCaretOffset}`
    )
  }
  return result
}

export async function verifySelectionEnterActivation(client) {
  await beginAction(client)
  await dispatchConcurrentRequests(client, [
    ...ordinaryKeyRequests({
      key: 'ArrowLeft',
      code: 'ArrowLeft',
      windowsVirtualKeyCode: 37,
      modifiers: 8
    }),
    ...ordinaryKeyRequests({
      key: 'Enter',
      code: 'Enter',
      windowsVirtualKeyCode: 13
    }),
    ...printableKeyRequests('x')
  ])
  await waitForCdpValue(
    client,
    `(() => {
      const lens = document.querySelector('[data-testid="source-lens"]')
      const editor = document.querySelector(
        '[data-testid="source-lens-monaco-editor"]'
      )
      return Boolean(lens && editor?.contains(document.activeElement))
    })()`,
    {
      timeoutMs: 5_000,
      description: 'the rapid keyboard selection Source Lens activation'
    }
  ).catch(async (error) => {
    const diagnostic = await readSelectionDiagnostic(client)
    throw new Error(
      `${error instanceof Error ? error.message : String(error)}\n` +
      `Selection Enter trace:\n${JSON.stringify(diagnostic, null, 2)}`
    )
  })
  const opened = await evaluateCdp(client, `(() => {
    const state = window.__tylinaBenchmark
    const latest = state.events.at(-1)?.detail
    return {
      baseRevision: state.baseRevision,
      finalRevision: latest?.sourceRevision ?? null,
      baseCaretOffset: state.baseCaretOffset,
      selectedStartOffset: latest?.selectedSourceRange?.start.offset ?? null,
      selectedEndOffset: latest?.selectedSourceRange?.end.offset ?? null
    }
  })()`)
  if (
    opened.finalRevision !== opened.baseRevision ||
    opened.selectedStartOffset === opened.selectedEndOffset ||
    opened.selectedEndOffset !== opened.baseCaretOffset
  ) {
    throw new Error(
      `Selection Enter changed revision or lost its range: ` +
      JSON.stringify(opened)
    )
  }

  await dispatchKey(client, {
    key: 'Escape',
    code: 'Escape',
    windowsVirtualKeyCode: 27
  })
  await waitForCdpValue(
    client,
    `(() => {
      const surface = document.querySelector('[data-testid="document-preview"]')
      return !document.querySelector('[data-testid="source-lens"]') &&
        document.activeElement === surface
    })()`,
    { description: 'Document selection focus after Lens cancellation' }
  )
  await dispatchKey(client, {
    key: 'ArrowRight',
    code: 'ArrowRight',
    windowsVirtualKeyCode: 39
  })
  await waitForCdpValue(
    client,
    `(() => {
      const detail = window.__tylinaBenchmark.events.at(-1)?.detail
      const range = detail?.selectedSourceRange
      return Boolean(
        detail?.sourceRevision === window.__tylinaBenchmark.baseRevision &&
        range &&
        range.start.offset === window.__tylinaBenchmark.baseCaretOffset &&
        range.end.offset === window.__tylinaBenchmark.baseCaretOffset &&
        detail.selectedRenderedPositions.length > 0
      )
    })()`,
    { description: 'the restored caret after selection Lens cancellation' }
  )
  return opened
}

export async function dispatchPrintableKey(client, character) {
  await dispatchOrderedRequests(client, printableKeyRequests(character))
}

export async function dispatchPrintableTextBurst(client, text) {
  await dispatchConcurrentRequests(
    client,
    [...text].flatMap(printableKeyRequests)
  )
}

export async function dispatchKey(client, key) {
  await dispatchOrderedRequests(client, ordinaryKeyRequests(key))
}

export async function dispatchKeyBurst(client, key, count) {
  await dispatchConcurrentRequests(
    client,
    Array.from({ length: count }, () => ordinaryKeyRequests(key)).flat()
  )
}

function printableKeyRequests(character) {
  const upperCharacter = character.toUpperCase()
  const windowsVirtualKeyCode = upperCharacter.charCodeAt(0)
  return [
    {
      type: 'keyDown',
      key: character,
      code: `Key${upperCharacter}`,
      text: character,
      unmodifiedText: character,
      windowsVirtualKeyCode,
      nativeVirtualKeyCode: windowsVirtualKeyCode
    },
    {
      type: 'keyUp',
      key: character,
      code: `Key${upperCharacter}`,
      windowsVirtualKeyCode,
      nativeVirtualKeyCode: windowsVirtualKeyCode
    }
  ]
}

function ordinaryKeyRequests({
  key,
  code,
  windowsVirtualKeyCode,
  modifiers = 0
}) {
  return [
    {
      type: 'rawKeyDown',
      key,
      code,
      windowsVirtualKeyCode,
      nativeVirtualKeyCode: windowsVirtualKeyCode,
      modifiers
    },
    {
      type: 'keyUp',
      key,
      code,
      windowsVirtualKeyCode,
      nativeVirtualKeyCode: windowsVirtualKeyCode,
      modifiers
    }
  ]
}

async function dispatchOrderedRequests(client, requests) {
  for (const request of requests) {
    await client.send('Input.dispatchKeyEvent', request)
  }
}

async function dispatchConcurrentRequests(client, requests) {
  await Promise.all(
    requests.map((request) => client.send('Input.dispatchKeyEvent', request))
  )
}

async function readSelectionDiagnostic(client) {
  return evaluateCdp(client, `(() => ({
    events: window.__tylinaBenchmark.events.map(({ t, detail }) => ({
      elapsedMs: t - window.__tylinaBenchmark.actionStartedAt,
      sourceRevision: detail.sourceRevision,
      renderGeneration: detail.renderGeneration,
      previewSourceRevision: detail.previewSourceRevision,
      previewRenderGeneration: detail.previewRenderGeneration,
      compileStatus: detail.compileStatus,
      compileError: detail.compileError,
      activeEditingSurface: detail.activeEditingSurface,
      selectedRange: detail.selectedSourceRange && [
        detail.selectedSourceRange.start.offset,
        detail.selectedSourceRange.end.offset
      ],
      renderedPositions: detail.selectedRenderedPositions.length,
      renderedSelectionBoxes: detail.selectedRenderedSelectionBoxes.length
    })),
    lastEvent: (() => {
      const event = window.__tylinaBenchmark.lastEvent
      return event && {
        sequence: event.sequence,
        elapsedMs: event.t - window.__tylinaBenchmark.actionStartedAt,
        sourceRevision: event.detail.sourceRevision,
        previewSourceRevision: event.detail.previewSourceRevision,
        previewRenderGeneration: event.detail.previewRenderGeneration,
        compileStatus: event.detail.compileStatus,
        selectedRange: event.detail.selectedSourceRange && [
          event.detail.selectedSourceRange.start.offset,
          event.detail.selectedSourceRange.end.offset
        ]
      }
    })(),
    activeAction: window.__tylinaBenchmark.activeSourceAction,
    errors: window.__tylinaBenchmark.errors,
    feedbackSamples: window.__tylinaDocumentFeedbackPerformanceSamples ?? [],
    dom: (() => {
      const active = document.activeElement
      const bridge = document.querySelector(
        '[data-testid="document-input-bridge"]'
      )
      const root = document.querySelector('[data-testid="tylina-root"]')
      const agent = document.querySelector('.workspaceAgentDockFrame')
      return {
        activeTag: active?.tagName ?? null,
        activeClass: active instanceof Element ? active.className : null,
        bridgeCount: document.querySelectorAll(
          '[data-testid="document-input-bridge"]'
        ).length,
        bridgeConnected: bridge?.isConnected ?? false,
        bridgeValue: bridge instanceof HTMLTextAreaElement ? bridge.value : null,
        compileStatus: root?.dataset.compileStatus ?? null,
        previewKind: root?.dataset.previewKind ?? null,
        agentVisible: agent?.dataset.visible ?? null,
        agentStatus: agent?.dataset.status ?? null
      }
    })()
  }))()`)
}

async function beginAction(
  client,
  {
    expectedRevisionDelta = 0,
    expectedPreviewRevisionDelta = expectedRevisionDelta,
    traceLabel = null
  } = {}
) {
  await evaluateCdp(client, `(() => {
    const state = window.__tylinaBenchmark
    const latest = state.events.at(-1)?.detail
    if (!latest) throw new Error('Benchmark instrumentation has no editor state')
    state.events.length = 0
    state.mutations.length = 0
    state.actionStartedAt = performance.now()
    state.baseRevision = latest.sourceRevision
    state.baseGeneration = latest.previewRenderGeneration
    state.baseSelectionStartOffset =
      latest.selectedSourceRange?.start.offset ?? null
    state.baseSelectionEndOffset =
      latest.selectedSourceRange?.end.offset ?? null
    state.baseCaretOffset =
      latest.selectedSourceRange?.start.offset === latest.selectedSourceRange?.end.offset
        ? latest.selectedSourceRange.start.offset
        : null
    state.activeSourceAction = null
    const traceLabel = ${JSON.stringify(traceLabel)}
    if (traceLabel) {
      const id = ++state.sourceActionId
      state.activeSourceAction = {
        id,
        label: traceLabel,
        targetRevision: state.baseRevision + ${expectedRevisionDelta},
        targetPreviewRevision:
          state.baseRevision + ${expectedPreviewRevisionDelta},
        trackCanonicalStages: ${expectedRevisionDelta} > 0,
        markedStages: {}
      }
      performance.mark(
        \`tylina:source:\${traceLabel}:\${id}:action:start\`
      )
    }
    if (window.__tylinaIncrementalSvgPerformanceSamples) {
      window.__tylinaIncrementalSvgPerformanceSamples.length = 0
    }
    if (window.__tylinaDocumentFeedbackPerformanceSamples) {
      window.__tylinaDocumentFeedbackPerformanceSamples.length = 0
    }
    if (window.__tylinaDocumentInteractionPerformanceSamples) {
      window.__tylinaDocumentInteractionPerformanceSamples.length = 0
    }
    if (window.__tylinaEditorCompileRequestSamples) {
      window.__tylinaEditorCompileRequestSamples.length = 0
    }
    return true
  })()`)
}

async function endSourceAction(client) {
  await evaluateCdp(client, `(() => {
    const action = window.__tylinaBenchmark.activeSourceAction
    if (!action) return false
    performance.mark(
      \`tylina:source:\${action.label}:\${action.id}:action:settled\`
    )
    window.__tylinaBenchmark.activeSourceAction = null
    return true
  })()`)
}
