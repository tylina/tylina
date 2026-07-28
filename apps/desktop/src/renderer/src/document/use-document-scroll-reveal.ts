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

export function useDocumentScrollReveal({
  documentSurfaceRef,
  previewKind,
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
  const activeRevealKeyRef = useRef<string | null>(
    externalEditTransitionRevealKey ?? feedbackRevealKey ?? null
  )
  activeRevealKeyRef.current =
    externalEditTransitionRevealKey ?? feedbackRevealKey ?? null
  const hasActiveFindMatch = documentFindOverlayBoxes.some(({ active }) => active)

  const handleDocumentScroll = useCallback((): void => {
    const activeRevealKey = activeRevealKeyRef.current
    if (activeRevealKey !== null) {
      handledRevealKeyRef.current = activeRevealKey
    }
  }, [])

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

    const revealKey =
      externalEditTransitionRevealKey ??
      feedbackRevealKey ??
      createRenderedTargetRevealKey(target, alignment)
    activeRevealKeyRef.current = revealKey
    if (handledRevealKeyRef.current === revealKey) return
    handledRevealKeyRef.current = revealKey

    const viewport = {
      scrollLeft: documentSurface.scrollLeft,
      scrollTop: documentSurface.scrollTop,
      clientWidth: documentSurface.clientWidth,
      clientHeight: documentSurface.clientHeight
    }
    const isExternalEditReveal = externalEditTransitionRevealKey !== null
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
