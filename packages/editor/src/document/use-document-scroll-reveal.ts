import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react'

import type { EditorState } from '../editor/state'
import type { SourceLensDraft } from '../source-lens/model'
import type { DocumentFindOverlayBox } from './find/use-document-find'
import {
  createDocumentScrollAdjustment,
  createDocumentScrollTargetFromClientRects,
  doesDocumentScrollTargetIntersectViewport,
  queryDocumentScrollTargetRects,
  type DocumentScrollAlignment,
  type DocumentScrollTarget
} from './scroll'

const DOCUMENT_SCROLL_REVEAL_MARGIN_PX = 48
const DOCUMENT_MANUAL_SCROLL_INTENT_WINDOW_MS = 250
const DOCUMENT_SCROLL_KEYS = new Set([
  'PageUp',
  'PageDown',
  'Home',
  'End',
  ' '
])

export function useDocumentScrollReveal({
  documentSurfaceRef,
  previewKind,
  previewLayoutKey,
  slidesModeEnabled,
  alignment,
  feedbackRevealKey,
  caretMappingPending,
  selectionMappingPending,
  sourceLensDraft,
  selectedRenderedPositions,
  selectedRenderedSelectionBoxes,
  documentFindOverlayBoxes,
  externalEditTransitionBoxes = [],
  externalEditTransitionRevealKey = null
}: {
  documentSurfaceRef: RefObject<HTMLElement | null>
  previewKind: EditorState['preview']['kind']
  previewLayoutKey: string
  slidesModeEnabled: boolean
  alignment: DocumentScrollAlignment
  feedbackRevealKey?: string | null
  caretMappingPending: boolean
  selectionMappingPending: boolean
  sourceLensDraft: SourceLensDraft | null
  selectedRenderedPositions: EditorState['selectedRenderedPositions']
  selectedRenderedSelectionBoxes: EditorState['selectedRenderedSelectionBoxes']
  documentFindOverlayBoxes: DocumentFindOverlayBox[]
  externalEditTransitionBoxes?: EditorState['selectedRenderedSelectionBoxes']
  externalEditTransitionRevealKey?: string | null
}): () => void {
  const handledRevealKeyRef = useRef<string | null>(null)
  const feedbackRevealKeyRef = useRef<string | null>(feedbackRevealKey ?? null)
  const pendingPointerRevealRef = useRef<{ feedbackRevealKey: string | null } | null>(null)
  const manualScrollIntentAtRef = useRef<number | null>(null)
  const activeRevealKeyRef = useRef<string | null>(
    externalEditTransitionRevealKey ?? feedbackRevealKey ?? null
  )
  feedbackRevealKeyRef.current = feedbackRevealKey ?? null
  activeRevealKeyRef.current =
    externalEditTransitionRevealKey ?? feedbackRevealKey ?? null
  const hasActiveFindMatch = documentFindOverlayBoxes.some(({ active }) => active)

  const handleDocumentScroll = useCallback((): void => {
    const manualScrollIntentAt = manualScrollIntentAtRef.current
    if (
      manualScrollIntentAt === null ||
      performance.now() - manualScrollIntentAt >
        DOCUMENT_MANUAL_SCROLL_INTENT_WINDOW_MS
    ) {
      return
    }
    pendingPointerRevealRef.current = null
    const activeRevealKey = activeRevealKeyRef.current
    if (activeRevealKey !== null) {
      handledRevealKeyRef.current = activeRevealKey
    }
  }, [])

  useLayoutEffect(() => {
    const documentSurface = documentSurfaceRef.current
    if (!documentSurface) return

    const clearPointerReveal = (): void => {
      pendingPointerRevealRef.current = null
    }
    const markManualScrollIntent = (): void => {
      manualScrollIntentAtRef.current = performance.now()
    }
    const handlePointerDown = (event: PointerEvent): void => {
      if (!(event.target instanceof Node) || !documentSurface.contains(event.target)) {
        clearPointerReveal()
        return
      }
      pendingPointerRevealRef.current = {
        feedbackRevealKey: feedbackRevealKeyRef.current
      }
    }
    const handlePointerMove = (event: PointerEvent): void => {
      if (event.buttons !== 0) markManualScrollIntent()
    }
    const handleScrollKey = (event: KeyboardEvent): void => {
      if (DOCUMENT_SCROLL_KEYS.has(event.key)) markManualScrollIntent()
    }

    window.addEventListener('pointerdown', handlePointerDown, true)
    window.addEventListener('pointercancel', clearPointerReveal, true)
    window.addEventListener('keydown', clearPointerReveal, true)
    window.addEventListener('beforeinput', clearPointerReveal, true)
    window.addEventListener('compositionstart', clearPointerReveal, true)
    window.addEventListener('paste', clearPointerReveal, true)
    window.addEventListener('cut', clearPointerReveal, true)
    documentSurface.addEventListener('wheel', markManualScrollIntent, {
      passive: true
    })
    documentSurface.addEventListener('touchmove', markManualScrollIntent, {
      passive: true
    })
    documentSurface.addEventListener('pointermove', handlePointerMove, true)
    documentSurface.addEventListener('keydown', handleScrollKey, true)
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true)
      window.removeEventListener('pointercancel', clearPointerReveal, true)
      window.removeEventListener('keydown', clearPointerReveal, true)
      window.removeEventListener('beforeinput', clearPointerReveal, true)
      window.removeEventListener('compositionstart', clearPointerReveal, true)
      window.removeEventListener('paste', clearPointerReveal, true)
      window.removeEventListener('cut', clearPointerReveal, true)
      documentSurface.removeEventListener('wheel', markManualScrollIntent)
      documentSurface.removeEventListener('touchmove', markManualScrollIntent)
      documentSurface.removeEventListener('pointermove', handlePointerMove, true)
      documentSurface.removeEventListener('keydown', handleScrollKey, true)
    }
  }, [documentSurfaceRef])

  useLayoutEffect(() => {
    if (previewKind !== 'typst' || slidesModeEnabled) return
    if (
      (caretMappingPending || selectionMappingPending) &&
      !sourceLensDraft &&
      !hasActiveFindMatch &&
      externalEditTransitionBoxes.length === 0
    ) return

    const documentSurface = documentSurfaceRef.current
    if (
      !documentSurface ||
      documentSurface.clientWidth <= 0 ||
      documentSurface.clientHeight <= 0
    ) {
      return
    }

    const targetRects = queryDocumentScrollTargetRects(documentSurface)
    const target = createDocumentScrollTargetFromClientRects({
      viewport: {
        scrollLeft: documentSurface.scrollLeft,
        scrollTop: documentSurface.scrollTop,
        clientWidth: documentSurface.clientWidth,
        clientHeight: documentSurface.clientHeight
      },
      viewportRect: documentSurface.getBoundingClientRect(),
      targetRects
    })
    if (!target) return

    const renderedTargetRevealKey = createRenderedTargetRevealKey(target, alignment)
    const baseRevealKey = externalEditTransitionRevealKey ?? (
      feedbackRevealKey
        ? [feedbackRevealKey, renderedTargetRevealKey].join('\u001f')
        : renderedTargetRevealKey
    )
    const revealKey = sourceLensDraft
      ? [baseRevealKey, previewLayoutKey].join('\u001f')
      : baseRevealKey
    activeRevealKeyRef.current = revealKey
    const userHandledPendingFeedback =
      externalEditTransitionRevealKey === null &&
      !sourceLensDraft &&
      !hasActiveFindMatch &&
      feedbackRevealKey !== null &&
      feedbackRevealKey !== undefined &&
      handledRevealKeyRef.current === feedbackRevealKey
    if (userHandledPendingFeedback) {
      handledRevealKeyRef.current = revealKey
      return
    }
    if (handledRevealKeyRef.current === revealKey) return
    handledRevealKeyRef.current = revealKey

    const viewport = {
      scrollLeft: documentSurface.scrollLeft,
      scrollTop: documentSurface.scrollTop,
      clientWidth: documentSurface.clientWidth,
      clientHeight: documentSurface.clientHeight
    }
    const isExternalEditReveal = externalEditTransitionRevealKey !== null
    const pendingPointerReveal = pendingPointerRevealRef.current
    if (
      !isExternalEditReveal &&
      !sourceLensDraft &&
      !hasActiveFindMatch &&
      pendingPointerReveal &&
      pendingPointerReveal.feedbackRevealKey !== feedbackRevealKey
    ) {
      pendingPointerRevealRef.current = null
      return
    }
    if (
      isExternalEditReveal &&
      doesDocumentScrollTargetIntersectViewport({ viewport, target })
    ) {
      return
    }

    const adjustment = createDocumentScrollAdjustment({
      viewport,
      target,
      marginPx: DOCUMENT_SCROLL_REVEAL_MARGIN_PX,
      alignment: isExternalEditReveal ? 'nearest' : alignment
    })
    if (!adjustment) return

    documentSurface.scrollTo({
      left: adjustment.scrollLeft,
      top: adjustment.scrollTop,
      behavior: 'auto'
    })
  }, [
    alignment,
    caretMappingPending,
    documentFindOverlayBoxes,
    externalEditTransitionBoxes,
    externalEditTransitionRevealKey,
    feedbackRevealKey,
    hasActiveFindMatch,
    previewKind,
    previewLayoutKey,
    selectedRenderedPositions,
    selectedRenderedSelectionBoxes,
    selectionMappingPending,
    slidesModeEnabled,
    sourceLensDraft,
    documentSurfaceRef
  ])

  return handleDocumentScroll
}

function createRenderedTargetRevealKey(
  target: DocumentScrollTarget,
  alignment: DocumentScrollAlignment
): string {
  return [alignment, target.left, target.top, target.width, target.height].join(':')
}
