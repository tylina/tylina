import { evaluateCdp, waitForCdpValue } from './cdp-client.mjs'

export function readDocumentInteractionFeedback(client) {
  return evaluateCdp(client, documentInteractionFeedbackExpression())
}

export function waitForDocumentInteractionFeedback(
  client,
  {
    afterEventCount = -1,
    previousSignature = null,
    previousSelectedRange = null,
    previousLogicalSignature = null,
    previousFeedbackSurface = null,
    previousOwnedSurfaceRange = null,
    requireSettledPreview = false,
    timeoutMs = 5_000,
    description = 'visible Document interaction feedback'
  } = {}
) {
  return waitForCdpValue(
    client,
    documentInteractionFeedbackExpression({
      afterEventCount,
      previousSignature,
      previousSelectedRange,
      previousLogicalSignature,
      previousFeedbackSurface,
      previousOwnedSurfaceRange,
      requireSettledPreview,
      requireUsable: true
    }),
    { timeoutMs, pollIntervalMs: 2, description }
  )
}

export function assertDocumentInteractionFeedback(state, label) {
  if (
    !state ||
    !state.selectedRange ||
    state.compileStatus !== 'success' ||
    state.compileError ||
    !state.feedbackVisible ||
    !state.feedbackOwned ||
    state.errors.length > 0
  ) {
    throw new Error(
      `${label} lost Document feedback: ${JSON.stringify(state)}`
    )
  }
}

function documentInteractionFeedbackExpression({
  afterEventCount = -1,
  previousSignature = null,
  previousSelectedRange = null,
  previousLogicalSignature = null,
  previousFeedbackSurface = null,
  previousOwnedSurfaceRange = null,
  requireSettledPreview = false,
  requireUsable = false
} = {}) {
  const previous = JSON.stringify(previousSignature)
  const previousRange = JSON.stringify(previousSelectedRange)
  const previousLogical = JSON.stringify(previousLogicalSignature)
  const previousSurface = JSON.stringify(previousFeedbackSurface)
  const previousOwnedRange = JSON.stringify(previousOwnedSurfaceRange)
  return `(() => {
    const benchmark = window.__tylinaBenchmark
    const detail = benchmark?.events?.at(-1)?.detail
    const range = detail?.selectedSourceRange
    const visibleRect = (element) => {
      const rect = element?.getBoundingClientRect()
      if (!rect) return null
      const visible = (rect.width > 0 || rect.height > 0) &&
        rect.right >= 0 && rect.left <= window.innerWidth &&
        rect.bottom >= 0 && rect.top <= window.innerHeight
      return visible
        ? [rect.x, rect.y, rect.width, rect.height]
        : null
    }
    const primary = document.querySelector(
      '[data-testid="source-caret"][data-primary="true"], ' +
      '[data-testid="source-selection-box"][data-primary="true"]'
    )
    const primaryRect = primary?.getBoundingClientRect() ?? null
    const primaryGeometry = visibleRect(primary)
    const lens = document.querySelector('[data-testid="source-lens"]')
    const preamble = document.querySelector(
      '[data-testid="document-preamble-area"]'
    )
    const active = document.activeElement
    const lensVisible = Boolean(visibleRect(lens))
    const lensValueLengthAttribute = lens
      ?.closest?.('.sourceLensPageHost')
      ?.getAttribute?.('data-source-lens-value-length') ?? null
    const lensValueLength = lensValueLengthAttribute === null
      ? null
      : Number(lensValueLengthAttribute)
    const preambleVisible = Boolean(visibleRect(preamble))
    const lensFocused = Boolean(lens?.contains(active))
    const preambleFocused = Boolean(preamble?.contains(active))
    const bridge = document.querySelector(
      '[data-testid="document-input-bridge"]'
    )
    const bridgeFocused = active === bridge
    const documentPreview = document.querySelector(
      '[data-testid="document-preview"]'
    )
    const documentPreviewFocused = active === documentPreview
    const ownedSurface = lensFocused
      ? lens
      : preambleFocused
        ? preamble
        : null
    const ownedCursorGeometry = [
      ...(ownedSurface?.querySelectorAll(
        '.cursor, .selected-text, .selectionHighlight'
      ) ?? [])
    ].map((node) => visibleRect(node)).filter(Boolean)
    const feedbackSurface = lensVisible && lensFocused
      ? 'lens'
      : preambleVisible && preambleFocused
        ? 'preamble'
        : primaryGeometry && (bridgeFocused || documentPreviewFocused)
          ? 'document'
          : null
    const primaryPageIndex = (
      primary?.closest?.('.typstPage[data-page-index]') ??
      lens?.closest?.('.typstPage[data-page-index]') ??
      lens?.closest?.('.sourceLensPageHost[data-source-lens-host-page]') ??
      preamble?.closest?.('.typstPage[data-page-index]')
    )?.getAttribute('data-page-index') ??
      lens?.closest?.('.sourceLensPageHost')
        ?.getAttribute?.('data-source-lens-host-page') ??
      null
    const eventCount = benchmark?.events?.length ?? 0
    const documentTargetKind = detail?.documentTargetKind ?? null
    const selectedRenderedPositions = detail?.selectedRenderedPositions ?? []
    const primaryRenderedPosition = selectedRenderedPositions[0]
      ? {
          pageIndex: selectedRenderedPositions[0].pageIndex,
          x: selectedRenderedPositions[0].x,
          y: selectedRenderedPositions[0].y,
          height: selectedRenderedPositions[0].height,
          kind: selectedRenderedPositions[0].kind,
          occurrenceId: selectedRenderedPositions[0].occurrenceId ?? null,
          caretAffinity: selectedRenderedPositions[0].caretAffinity ?? null
        }
      : null
    const anchorRecovery = detail?.documentAnchorPageCountRecovery ?? null
    const anchorRecoverySignature = anchorRecovery
      ? [
          anchorRecovery.direction,
          anchorRecovery.skippedRange?.start?.offset ?? null,
          anchorRecovery.skippedRange?.end?.offset ?? null
        ]
      : null
    const structureReturnTarget =
      detail?.documentStructureSelectionReturnTarget ?? null
    const structureReturnSignature = structureReturnTarget
      ? [
          structureReturnTarget.enteredByDirection,
          structureReturnTarget.originKind,
          structureReturnTarget.originRange?.start?.offset ?? null,
          structureReturnTarget.originRange?.end?.offset ?? null
        ]
      : null
    const logicalSignature = JSON.stringify([
      range?.start.offset ?? null,
      range?.end.offset ?? null,
      feedbackSurface,
      documentTargetKind,
      anchorRecoverySignature,
      structureReturnSignature
    ])
    const signature = JSON.stringify([
      range?.start.offset ?? null,
      range?.end.offset ?? null,
      feedbackSurface,
      primaryGeometry,
      primaryRenderedPosition,
      ownedCursorGeometry,
      active?.getAttribute?.('data-testid') ?? active?.tagName ?? null
    ])
    const state = {
      eventCount,
      sourceRevision: detail?.sourceRevision ?? null,
      previewSourceRevision: detail?.previewSourceRevision ?? null,
      compileInputVariant: detail?.compileInputVariant ?? null,
      compileStatus: detail?.compileStatus ?? null,
      compileError: detail?.compileError ?? null,
      selectedRange: range
        ? [range.start.offset, range.end.offset]
        : null,
      renderedPositionCount: selectedRenderedPositions.length,
      primaryRenderedPosition,
      renderedSelectionBoxCount:
        detail?.selectedRenderedSelectionBoxes?.length ?? 0,
      documentTargetKind,
      anchorRecoverySignature,
      structureReturnSignature,
      feedbackSurface,
      feedbackVisible: Boolean(feedbackSurface),
      feedbackOwned: Boolean(feedbackSurface),
      primaryPageIndex: primaryPageIndex === null
        ? null
        : Number(primaryPageIndex),
      primaryGeometry,
      primaryRawGeometry: primaryRect
        ? [
            primaryRect.x,
            primaryRect.y,
            primaryRect.width,
            primaryRect.height
          ]
        : null,
      previewScrollTop: documentPreview?.scrollTop ?? null,
      previewClientHeight: documentPreview?.clientHeight ?? null,
      ownedCursorGeometry,
      bridgeFocused,
      documentPreviewFocused,
      lensVisible,
      lensFocused,
      lensValueLength,
      preambleVisible,
      preambleFocused,
      signature,
      logicalSignature,
      errors: benchmark?.errors ?? []
    }
    const eventAdvanced = ${afterEventCount} < 0 ||
      state.eventCount > ${afterEventCount}
    const presentationChanged = eventAdvanced && (
      ${previous} === null || state.signature !== ${previous}
    )
    const selectedRangeChanged = ${previousRange} === null ||
      !state.selectedRange ||
      state.selectedRange[0] !== ${previousRange}?.[0] ||
      state.selectedRange[1] !== ${previousRange}?.[1]
    const logicalStateChanged = ${previousLogical} === null ||
      state.logicalSignature !== ${previousLogical}
    const changed = presentationChanged && selectedRangeChanged &&
      logicalStateChanged
    const ownedSurfaceExitPending =
      (${previousSurface} === 'lens' || ${previousSurface} === 'preamble') &&
      feedbackSurface !== ${previousSurface} &&
      ${previousOwnedRange} !== null && state.selectedRange && (
        (
          state.selectedRange[0] === ${previousOwnedRange}?.[0] &&
          state.selectedRange[1] === ${previousOwnedRange}?.[1]
        ) || (
          state.selectedRange[0] === state.selectedRange[1] &&
          (
            state.selectedRange[0] === ${previousOwnedRange}?.[0] ||
            state.selectedRange[0] === ${previousOwnedRange}?.[1]
          )
        )
      )
    const documentTargetSurfacePending = Boolean(
      (documentTargetKind === 'invisible-source' ||
        documentTargetKind === 'provider-coarse') &&
      feedbackSurface === 'document'
    )
    const usable = changed && !ownedSurfaceExitPending &&
      !documentTargetSurfacePending && state.selectedRange &&
      state.compileStatus === 'success' && !state.compileError &&
      state.feedbackVisible && state.feedbackOwned && state.errors.length === 0
    const settledPreview = state.previewSourceRevision ===
      state.sourceRevision +
        (state.compileInputVariant === 'canonical' ? 0 : 1)
    return ${requireUsable
      ? `(usable && (${requireSettledPreview ? 'settledPreview' : 'true'})) ? state : null`
      : 'state'}
  })()`
}
