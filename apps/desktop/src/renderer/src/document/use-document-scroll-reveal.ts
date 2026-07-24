import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react'

import type { EditorState } from '../editor/state'
import type { SourceLensDraft } from '../source-lens/model'
import type { DocumentFindOverlayBox } from './find/use-document-find'
import {
  createDocumentScrollAdjustment,
  createDocumentScrollTargetFromClientRects,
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
  documentFindOverlayBoxes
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
}): () => void {
  const handledRevealKeyRef = useRef<string | null>(null)
  const activeRevealKeyRef = useRef<string | null>(feedbackRevealKey ?? null)
  activeRevealKeyRef.current = feedbackRevealKey ?? null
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
      !hasActiveFindMatch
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

    const revealKey = feedbackRevealKey ?? createRenderedTargetRevealKey(target, alignment)
    activeRevealKeyRef.current = revealKey
    if (handledRevealKeyRef.current === revealKey) return
    handledRevealKeyRef.current = revealKey

    const adjustment = createDocumentScrollAdjustment({
      viewport: {
        scrollLeft: documentSurface.scrollLeft,
        scrollTop: documentSurface.scrollTop,
        clientWidth: documentSurface.clientWidth,
        clientHeight: documentSurface.clientHeight
      },
      target,
      marginPx: DOCUMENT_SCROLL_REVEAL_MARGIN_PX,
      alignment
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
