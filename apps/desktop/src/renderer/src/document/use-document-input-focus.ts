import { useEffect, type MutableRefObject, type RefObject } from 'react'

import type { DocumentInputBridgePlacement } from './input-bridge'
import { isInteractiveDocumentControl } from './preview-fallback'

export function useDocumentInputFocus({
  documentSurfaceRef,
  inputBridgeRef,
  handledDocumentFocusRequestRef,
  documentFocusRequest,
  hasDocumentInputBridge,
  hasDocumentSelectionFeedback,
  hasSourceLensDraft,
  inputBridgePageIndex,
  visibleDocumentPageIndex,
  activeInputBridgePlacement
}: {
  documentSurfaceRef: RefObject<HTMLElement | null>
  inputBridgeRef: RefObject<HTMLTextAreaElement | null>
  handledDocumentFocusRequestRef: MutableRefObject<number>
  documentFocusRequest: number
  hasDocumentInputBridge: boolean
  hasDocumentSelectionFeedback: boolean
  hasSourceLensDraft: boolean
  inputBridgePageIndex: number | undefined
  visibleDocumentPageIndex: number | undefined
  activeInputBridgePlacement: DocumentInputBridgePlacement | null
}): void {
  useEffect(() => {
    if (!hasDocumentInputBridge) return

    const hasNewDocumentFocusRequest =
      handledDocumentFocusRequestRef.current !== documentFocusRequest
    handledDocumentFocusRequestRef.current = documentFocusRequest
    if (hasSourceLensDraft) return

    if (!activeInputBridgePlacement) {
      if (hasNewDocumentFocusRequest) {
        documentSurfaceRef.current?.focus({ preventScroll: true })
        return
      }
      if (!hasDocumentSelectionFeedback) return

      const documentSurface = documentSurfaceRef.current
      if (!documentSurface) return

      const activeElement = document.activeElement
      if (
        hasNewDocumentFocusRequest ||
        activeElement === document.body ||
        !activeElement ||
        !isInteractiveDocumentControl(activeElement)
      ) {
        documentSurface.focus({ preventScroll: true })
      }
      return
    }

    const inputBridge = inputBridgeRef.current
    if (!inputBridge) return

    const activeElement = document.activeElement
    if (hasNewDocumentFocusRequest) {
      inputBridge.focus({ preventScroll: true })
      return
    }
    if (
      activeElement === inputBridge ||
      activeElement === document.body ||
      !activeElement ||
      !isInteractiveDocumentControl(activeElement)
    ) {
      inputBridge.focus({ preventScroll: true })
    }
  }, [
    activeInputBridgePlacement?.style.height,
    activeInputBridgePlacement?.style.left,
    activeInputBridgePlacement?.style.top,
    documentFocusRequest,
    documentSurfaceRef,
    handledDocumentFocusRequestRef,
    hasDocumentInputBridge,
    hasDocumentSelectionFeedback,
    hasSourceLensDraft,
    inputBridgePageIndex,
    inputBridgeRef,
    visibleDocumentPageIndex
  ])
}
