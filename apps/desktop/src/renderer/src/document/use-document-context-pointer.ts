import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent
} from 'react'

import { createPagePointFromClientPoint, type EditorState } from '../editor/state'
import type { DocumentLinkEditorTarget } from './use-document-link-editor'
import type { DocumentContextChromeTarget } from './use-document-context-chrome'

export interface DocumentPointerPagePoint {
  pageIndex: number
  pagePoint: { x: number; y: number }
}

const CONTEXT_CHROME_EXIT_MS = 120

export function useDocumentContextPointer({
  enabled,
  hasSelectionFeedback,
  hasSourceLensDraft,
  hasContentPasteSession,
  blankLinePosition,
  blockTarget,
  linkTarget,
  linkEditorExpanded,
  onClearHoverTarget
}: {
  enabled: boolean
  hasSelectionFeedback: boolean
  hasSourceLensDraft: boolean
  hasContentPasteSession: boolean
  blankLinePosition: EditorState['selectedRenderedPositions'][number] | null
  blockTarget: DocumentContextChromeTarget | null
  linkTarget: DocumentLinkEditorTarget | null
  linkEditorExpanded: boolean
  onClearHoverTarget?: () => void
}) {
  const [visible, setVisible] = useState(false)
  const [lastPoint, setLastPoint] = useState<DocumentPointerPagePoint | null>(null)
  const showAt = useCallback((hit: DocumentPointerPagePoint): void => {
    setVisible(enabled)
    setLastPoint(enabled ? hit : null)
  }, [enabled])
  const show = useCallback((): void => setVisible(enabled), [enabled])
  const hide = useCallback((): void => {
    setVisible(false)
    setLastPoint(null)
    onClearHoverTarget?.()
  }, [onClearHoverTarget])
  const isNearBlankLine = Boolean(
    visible && blankLinePosition && isDocumentPointNearPosition(lastPoint, blankLinePosition)
  )
  const isObscured = hasSourceLensDraft || hasContentPasteSession
  const isNearCaretBlock = Boolean(
    blockTarget?.activation !== 'caret' ||
    isDocumentPointNearBoxes(lastPoint, blockTarget.boxes)
  )
  const canShowSelection =
    enabled && visible && hasSelectionFeedback && !isObscured
  const canShowBlock =
    enabled && visible && !hasSelectionFeedback && !isNearBlankLine &&
    Boolean(blockTarget) && isNearCaretBlock && !isObscured
  const canShowBlankLine = enabled && isNearBlankLine
  const canShowLink = enabled && !hasSelectionFeedback && !isObscured && Boolean(
    linkTarget && (
      linkEditorExpanded ||
      (visible && isDocumentPointNearLinkBoxes(lastPoint, linkTarget.boxes))
    )
  )
  const hasActiveChrome = canShowSelection || canShowBlock || canShowBlankLine || canShowLink
  const [hasExitingChrome, setHasExitingChrome] = useState(false)
  const hadActiveChromeRef = useRef(false)

  useEffect(() => {
    if (hasActiveChrome) {
      hadActiveChromeRef.current = true
      setHasExitingChrome(false)
      return
    }
    if (!hadActiveChromeRef.current) return
    setHasExitingChrome(true)
    const timer = window.setTimeout(() => {
      hadActiveChromeRef.current = false
      setHasExitingChrome(false)
    }, CONTEXT_CHROME_EXIT_MS)
    return () => window.clearTimeout(timer)
  }, [hasActiveChrome])

  return {
    show,
    showAt,
    hide,
    canShowSelection,
    canShowBlock,
    canShowBlankLine,
    canShowLink,
    hasVisibleChrome: hasActiveChrome || hasExitingChrome
  }
}

export function isDocumentPointNearLinkBoxes(
  hit: DocumentPointerPagePoint | null,
  boxes: DocumentLinkEditorTarget['boxes']
): boolean {
  if (!hit) return false
  return boxes.some((box) => {
    if (box.pageIndex !== hit.pageIndex) return false
    const horizontalMargin = Math.max(12, box.height * 1.25)
    const verticalMargin = Math.max(12, box.height * 1.5)
    return hit.pagePoint.x >= box.x - horizontalMargin &&
      hit.pagePoint.x <= box.x + box.width + horizontalMargin &&
      hit.pagePoint.y >= box.y - verticalMargin &&
      hit.pagePoint.y <= box.y + box.height + verticalMargin
  })
}

export function isDocumentPointNearBoxes(
  hit: DocumentPointerPagePoint | null,
  boxes: DocumentContextChromeTarget['boxes']
): boolean {
  if (!hit) return false
  return boxes.some((box) => {
    if (box.pageIndex !== hit.pageIndex) return false
    const margin = Math.max(18, box.height * 1.5)
    return hit.pagePoint.y >= box.y - margin &&
      hit.pagePoint.y <= box.y + box.height + margin
  })
}

export function isDocumentPointNearPosition(
  hit: DocumentPointerPagePoint | null,
  position: EditorState['selectedRenderedPositions'][number] | null
): boolean {
  return Boolean(
    hit &&
    position &&
    hit.pageIndex === position.pageIndex &&
    Math.abs(hit.pagePoint.y - position.y) <= Math.max(18, position.height * 2)
  )
}

export function createDocumentPointerPagePoint(
  event: PointerEvent<HTMLElement> | MouseEvent<HTMLElement>,
  pageIndex: number,
  pageSize: { width: number; height: number }
): DocumentPointerPagePoint {
  return {
    pageIndex,
    pagePoint: createPagePointFromClientPoint({
      clientPoint: { x: event.clientX, y: event.clientY },
      pageRect: event.currentTarget.getBoundingClientRect(),
      pageSize
    })
  }
}
