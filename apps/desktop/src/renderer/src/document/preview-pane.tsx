import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type {
  ClipboardEvent as ReactClipboardEvent,
  CompositionEvent as ReactCompositionEvent,
  FormEvent as ReactFormEvent,
  JSX,
  KeyboardEvent,
  MouseEvent as ReactMouseEvent,
  ReactNode
} from 'react'
import type { DocumentContext, SourceCommandKind } from '@tylina/document-intelligence'

import type { IncrementalSvgFrame } from '../../../shared/document-intelligence'
import type { AppLocale } from '../../../shared/locale'
import type { SourceEditorDiagnosticMarker } from '../source-editor/language-service/bridge'
import type { SourceEditorLanguageServiceSession } from '../source-editor/language-service/session'
import type { SourceLensLanguageContext } from '../source-lens/language-context'
import {
  createSourceLensDraftSessionKey,
  type SourceLensDraft,
  type SourceLensHistoryRequest
} from '../source-lens/model'
import { SourceLensEditor } from '../source-lens/ui'
import type { SelectionFormatCommand } from './selection-toolbar'
import type { DocumentBlockContextAction } from './context-chrome'
import { DocumentContextChromeLayer } from './context-chrome-layer'
import type { DocumentContextChromeTarget } from './use-document-context-chrome'
import {
  createDocumentPointerPagePoint,
  isDocumentPointNearPosition,
  useDocumentContextPointer,
  type DocumentPointerPagePoint
} from './use-document-context-pointer'
import { ContentImportPicker } from '../clipboard/content-import-picker'
import type {
  ContentInputFormat,
  ContentPasteSession
} from '../clipboard/content-import-model'
import type { EditorCompileQueueRequest } from '../compile/flow'
import {
  type DocumentArrowDirection,
  type DocumentWhitespaceHint,
  type EditorState,
  type IncrementalSvgRenderStateResult
} from '../editor/state'
import {
  createPageOverlayCaretBox,
  createPageOverlaySelectionBox
} from '../editor/state'
import {
  createDocumentInputBridgePlacement,
  type DocumentInputBridgePlacement
} from './input-bridge'
import {
  createDocumentScrollAdjustment,
  createDocumentScrollTargetFromClientRects,
  queryDocumentScrollTargetRects,
  type DocumentScrollAlignment
} from './scroll'
import {
  createTypstPageOverlayStyle,
  createTypstPreviewDocumentSize,
  createTypstPreviewStackStyle,
  createTypstSlidesPageOverlayStyle,
  createTypstSlidesPreviewStackStyle,
  createTypstSlidesSvgRootStyle
} from '../preview/geometry'
import {
  createIncrementalSvgDomRenderer,
  type IncrementalSvgDomRenderer
} from '../preview/incremental-svg-dom-renderer'
import {
  createIncrementalSvgRenderStateResult,
  createSourceLensAvoidanceBoxes,
  DocumentWhitespaceHintOverlay,
  type ActiveWhitespaceHintDisplay
} from './preview-overlays'
import { isInteractiveDocumentControl, PreviewFallback } from './preview-fallback'
import { SlidesModeControls, useSlidesModeController } from './slides-mode'

export { WorkspaceNoMainDocumentSurface } from './preview-overlays'
export type { ActiveWhitespaceHintDisplay } from './preview-overlays'

export interface PreviewPagePoint extends DocumentPointerPagePoint {}

export interface PreviewPagePointerPoint extends PreviewPagePoint {
  clientPoint: { x: number; y: number }
  shiftKey: boolean
}

export interface IncrementalSvgRenderJob {
  request: EditorCompileQueueRequest
  frame: IncrementalSvgFrame
}

const DOCUMENT_SCROLL_REVEAL_MARGIN_PX = 48

export function PreviewPane({
  lines,
  svgPages,
  slidesModeEnabled = false,
  documentWhitespaceHint,
  whitespaceHintDisplay,
  documentPrefixArea,
  selectedRenderedPositions,
  selectedRenderedSelectionBoxes,
  renderedFeedbackScrollAlignment = 'nearest',
  sourceLensDraft,
  sourceLensHistoryRequest,
  sourceLensOwnedToolActive = false,
  contentPasteSession = null,
  locale = 'en',
  preserveInputBridgePlacement = false,
  documentFocusRequest = 0,
  canCommitSourceLensDraft,
  canOpenSourceLens,
  sourceLensLanguageContext,
  isSourceLensLanguageServiceDocumentSynced,
  sourceEditorLanguageServiceSession,
  sourceEditorDiagnosticMarkers,
  previewKind,
  compileStatus,
  compileError,
  incrementalSvgRenderJob,
  onIncrementalSvgRenderResult,
  onIncrementalSvgRenderError,
  onIncrementalSvgRendererReset,
  onPagePoint,
  onPageDragStart,
  onPageDragMove,
  onPageDragEnd,
  onPageDoubleClick,
  onKeyDown,
  onCopy,
  onCut,
  onPaste,
  onCompositionStart,
  onCompositionUpdate,
  onCompositionEnd,
  onInput,
  onContextMenu,
  onActivateDocumentSurface,
  onOpenSourceLens,
  contextChromeEnabled = false,
  selectionContext,
  hoverContextTarget,
  onPageHover,
  onClearHoverContext,
  onBlockCommand,
  onBlockAction,
  onOpenQuickInsert,
  selectedVisualStructure,
  onFormatSelection,
  onOpenTableEditor,
  onOpenMermaidEditor,
  onChangeSourceLensDraft,
  onCommitSourceLens,
  onCancelSourceLens,
  onRequestSourceLensFinish,
  onSelectContentPasteFormat,
  onDismissContentPaste
}: {
  lines: string[]
  svgPages: EditorState['preview']['svgPages']
  slidesModeEnabled?: boolean
  documentWhitespaceHint: DocumentWhitespaceHint | null
  whitespaceHintDisplay: ActiveWhitespaceHintDisplay | null
  documentPrefixArea?: ReactNode
  selectedRenderedPositions: EditorState['selectedRenderedPositions']
  selectedRenderedSelectionBoxes: EditorState['selectedRenderedSelectionBoxes']
  renderedFeedbackScrollAlignment?: DocumentScrollAlignment
  sourceLensDraft: SourceLensDraft | null
  sourceLensHistoryRequest?: SourceLensHistoryRequest | null
  sourceLensOwnedToolActive?: boolean
  contentPasteSession?: ContentPasteSession | null
  locale?: AppLocale
  preserveInputBridgePlacement?: boolean
  documentFocusRequest?: number
  canCommitSourceLensDraft: boolean
  canOpenSourceLens: boolean
  sourceLensLanguageContext: SourceLensLanguageContext | null
  isSourceLensLanguageServiceDocumentSynced: boolean
  sourceEditorLanguageServiceSession: SourceEditorLanguageServiceSession | null
  sourceEditorDiagnosticMarkers: SourceEditorDiagnosticMarker[]
  previewKind: EditorState['preview']['kind']
  compileStatus: EditorState['compileStatus']
  compileError: string | null
  incrementalSvgRenderJob?: IncrementalSvgRenderJob | null
  onIncrementalSvgRenderResult?: (
    request: EditorCompileQueueRequest,
    result: IncrementalSvgRenderStateResult
  ) => void
  onIncrementalSvgRenderError?: (
    request: EditorCompileQueueRequest,
    error: unknown
  ) => void
  onIncrementalSvgRendererReset?: () => void
  onPagePoint?: (hit: PreviewPagePoint) => void
  onPageDragStart?: (hit: PreviewPagePointerPoint) => void
  onPageDragMove?: (hit: PreviewPagePointerPoint) => void
  onPageDragEnd?: (hit: PreviewPagePointerPoint) => void
  onPageDoubleClick?: (hit: PreviewPagePoint) => void
  onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void
  onCopy?: (event: ReactClipboardEvent<HTMLElement>) => void
  onCut?: (event: ReactClipboardEvent<HTMLElement>) => void
  onPaste?: (event: ReactClipboardEvent<HTMLElement>) => void
  onCompositionStart?: (event: ReactCompositionEvent<HTMLElement>) => void
  onCompositionUpdate?: (event: ReactCompositionEvent<HTMLElement>) => void
  onCompositionEnd?: (event: ReactCompositionEvent<HTMLElement>) => void
  onInput?: (event: ReactFormEvent<HTMLTextAreaElement>) => void
  onContextMenu?: () => void
  onActivateDocumentSurface?: () => void
  onOpenSourceLens?: () => void
  contextChromeEnabled?: boolean
  selectionContext?: DocumentContext | null
  hoverContextTarget?: DocumentContextChromeTarget | null
  onPageHover?: (hit: PreviewPagePoint) => void
  onClearHoverContext?: () => void
  onBlockCommand?: (
    command: SourceCommandKind,
    target?: DocumentContextChromeTarget
  ) => void
  onBlockAction?: (
    action: DocumentBlockContextAction,
    target: DocumentContextChromeTarget
  ) => void
  onOpenQuickInsert?: () => void
  selectedVisualStructure?: 'table' | 'mermaid' | null
  onFormatSelection?: (command: SelectionFormatCommand) => void
  onOpenTableEditor?: () => void
  onOpenMermaidEditor?: () => void
  onChangeSourceLensDraft?: (value: string) => void
  onCommitSourceLens?: () => void
  onCancelSourceLens?: () => void
  onRequestSourceLensFinish?: (direction?: DocumentArrowDirection) => void
  onSelectContentPasteFormat?: (format: ContentInputFormat) => void
  onDismissContentPaste?: () => void
}): JSX.Element {
  const documentSurfaceRef = useRef<HTMLElement>(null)
  const incrementalSvgRootRef = useRef<HTMLDivElement>(null)
  const incrementalSvgRendererRef = useRef<IncrementalSvgDomRenderer | null>(null)
  const incrementalSvgRenderJobKeyRef = useRef<string | null>(null)
  const incrementalSvgRehydrateRequestKeyRef = useRef<string | null>(null)
  const inputBridgeRef = useRef<HTMLTextAreaElement>(null)
  const handledDocumentFocusRequestRef = useRef(0)
  const inputBridgeCompositionReleaseFrameRef = useRef<number | null>(null)
  const [isInputBridgeComposing, setIsInputBridgeComposing] = useState(false)
  const [isBlockMenuExpanded, setIsBlockMenuExpanded] = useState(false)
  const [compositionInputBridgePlacement, setCompositionInputBridgePlacement] =
    useState<DocumentInputBridgePlacement | null>(null)
  const hasDocumentInputBridge = Boolean(
    onKeyDown || onPaste || onCompositionStart || onCompositionEnd || onInput
  )
  const inputBridgePlacement = createDocumentInputBridgePlacement({
    selectedRenderedPositions,
    svgPages
  })
  const retainedInputBridgePlacementRef = useRef<DocumentInputBridgePlacement | null>(null)
  useLayoutEffect(() => {
    if (inputBridgePlacement) {
      retainedInputBridgePlacementRef.current = inputBridgePlacement
      return
    }

    if (!preserveInputBridgePlacement) {
      retainedInputBridgePlacementRef.current = null
    }
  }, [
    preserveInputBridgePlacement,
    inputBridgePlacement?.pageIndex,
    inputBridgePlacement?.style.left,
    inputBridgePlacement?.style.top,
    inputBridgePlacement?.style.height
  ])
  const retainedInputBridgePlacement = preserveInputBridgePlacement
    ? retainedInputBridgePlacementRef.current
    : null
  const shouldMountIncrementalSvgRoot =
    previewKind === 'typst' || previewKind === 'loading' || Boolean(incrementalSvgRenderJob)
  const activeInputBridgePlacement = isInputBridgeComposing
    ? (compositionInputBridgePlacement ?? inputBridgePlacement)
    : (inputBridgePlacement ?? retainedInputBridgePlacement)
  const inputBridgePageIndex = activeInputBridgePlacement?.pageIndex
  const hasDocumentSelectionFeedback = selectedRenderedSelectionBoxes.length > 0
  const hasSourceLensDraft = sourceLensDraft !== null
  const blankLinePosition = documentWhitespaceHint?.kind === 'blank-lines'
    ? (selectedRenderedPositions[0] ?? null)
    : null
  const pointerContext = useDocumentContextPointer({
    enabled: contextChromeEnabled,
    hasSelectionFeedback: hasDocumentSelectionFeedback,
    hasSourceLensDraft,
    hasContentPasteSession: Boolean(contentPasteSession),
    blankLinePosition,
    blockTarget: hoverContextTarget ?? null,
    onClearHoverTarget: onClearHoverContext
  })
  const hideContextChrome = (): void => {
    setIsBlockMenuExpanded(false)
    pointerContext.hide()
  }
  const handleBlockMenuExpandedChange = (expanded: boolean): void => {
    setIsBlockMenuExpanded(expanded)
    if (!expanded) onClearHoverContext?.()
  }
  const whitespaceHintPosition =
    sourceLensDraft || !documentWhitespaceHint || pointerContext.hasVisibleChrome
      ? null
      : (selectedRenderedPositions[0] ?? null)
  const typstPreviewDocumentSize = createTypstPreviewDocumentSize(svgPages)
  const slidesModeController = useSlidesModeController({
    enabled: slidesModeEnabled && previewKind === 'typst',
    pages: svgPages,
    feedbackPageIndex:
      activeInputBridgePlacement?.pageIndex ??
      sourceLensDraft?.anchorBoxes[0]?.pageIndex ??
      selectedRenderedPositions[0]?.pageIndex ??
      selectedRenderedSelectionBoxes.at(-1)?.pageIndex ??
      null
  })
  const slidesModePage = slidesModeController.enabled
    ? slidesModeController.currentPage
    : null
  const visibleSvgPages = slidesModePage ? [slidesModePage] : svgPages
  const typstPreviewStackStyle = slidesModePage
    ? createTypstSlidesPreviewStackStyle(slidesModePage)
    : createTypstPreviewStackStyle(typstPreviewDocumentSize)
  const incrementalSvgRootStyle = slidesModePage && typstPreviewDocumentSize
    ? createTypstSlidesSvgRootStyle({
        page: slidesModePage,
        documentSize: typstPreviewDocumentSize
      })
    : undefined

  const cancelInputBridgeCompositionRelease = (): void => {
    if (inputBridgeCompositionReleaseFrameRef.current !== null) {
      cancelAnimationFrame(inputBridgeCompositionReleaseFrameRef.current)
      inputBridgeCompositionReleaseFrameRef.current = null
    }
  }

  const releaseInputBridgeCompositionPlacement = (): void => {
    cancelInputBridgeCompositionRelease()
    setIsInputBridgeComposing(false)
    setCompositionInputBridgePlacement(null)
  }

  const scheduleInputBridgeCompositionRelease = (): void => {
    cancelInputBridgeCompositionRelease()
    inputBridgeCompositionReleaseFrameRef.current = requestAnimationFrame(() => {
      inputBridgeCompositionReleaseFrameRef.current = null
      setIsInputBridgeComposing(false)
      setCompositionInputBridgePlacement(null)
    })
  }

  const resetIncrementalSvgDomRenderer = ({
    releaseSession = true,
    clearRoot = true
  }: {
    releaseSession?: boolean
    clearRoot?: boolean
  } = {}): void => {
    incrementalSvgRendererRef.current?.dispose({ releaseSession, clearRoot })
    incrementalSvgRendererRef.current = null
    incrementalSvgRenderJobKeyRef.current = null
    incrementalSvgRehydrateRequestKeyRef.current = null
  }

  useEffect(() => {
    return () => {
      cancelInputBridgeCompositionRelease()
      resetIncrementalSvgDomRenderer()
    }
  }, [])

  useEffect(() => {
    if (
      !incrementalSvgRenderJob ||
      !onIncrementalSvgRenderResult ||
      !onIncrementalSvgRenderError
    ) {
      return
    }

    const rootElement = incrementalSvgRootRef.current
    if (!rootElement) {
      return
    }

    if (
      !incrementalSvgRendererRef.current &&
      incrementalSvgRenderJob.frame.frameKind !== 'new'
    ) {
      onIncrementalSvgRendererReset?.()
      return
    }

    const jobKey = `${incrementalSvgRenderJob.request.queueKey}:${incrementalSvgRenderJob.frame.sourceRevision}:${incrementalSvgRenderJob.frame.frameKind}`
    if (incrementalSvgRenderJobKeyRef.current === jobKey) {
      return
    }

    let cancelled = false
    const applyFrame = async (): Promise<void> => {
      const renderer =
        incrementalSvgRendererRef.current ??
        (await createIncrementalSvgDomRenderer({ rootElement }))
      incrementalSvgRendererRef.current = renderer
      const renderResult = await renderer.applyFrame(incrementalSvgRenderJob.frame)
      if (cancelled) {
        return
      }

      incrementalSvgRenderJobKeyRef.current = jobKey
      incrementalSvgRehydrateRequestKeyRef.current = null
      onIncrementalSvgRenderResult(
        incrementalSvgRenderJob.request,
        createIncrementalSvgRenderStateResult(renderResult)
      )
    }

    void applyFrame().catch((error) => {
      if (!cancelled) {
        resetIncrementalSvgDomRenderer({ releaseSession: false, clearRoot: false })
        onIncrementalSvgRenderError(incrementalSvgRenderJob.request, error)
      }
    })

    return () => {
      cancelled = true
    }
  }, [
    incrementalSvgRenderJob,
    onIncrementalSvgRenderResult,
    onIncrementalSvgRenderError,
    onIncrementalSvgRendererReset
  ])

  useEffect(() => {
    if (
      previewKind !== 'typst' ||
      incrementalSvgRenderJob ||
      !onIncrementalSvgRendererReset ||
      svgPages.length === 0
    ) {
      return
    }

    const rootElement = incrementalSvgRootRef.current
    if (!rootElement || rootElement.querySelector('svg')) {
      return
    }

    const rehydrateKey = svgPages
      .map(
        (page) =>
          `${page.pageIndex}:${page.pageSize.width}:${page.pageSize.height}`
      )
      .join('|')
    if (incrementalSvgRehydrateRequestKeyRef.current === rehydrateKey) {
      return
    }

    incrementalSvgRehydrateRequestKeyRef.current = rehydrateKey
    onIncrementalSvgRendererReset()
  }, [
    previewKind,
    incrementalSvgRenderJob,
    onIncrementalSvgRendererReset,
    svgPages
  ])

  useLayoutEffect(() => {
    if (previewKind !== 'typst' || slidesModeController.enabled) {
      return
    }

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
    if (!target) {
      return
    }

    const adjustment = createDocumentScrollAdjustment({
      viewport: {
        scrollLeft: documentSurface.scrollLeft,
        scrollTop: documentSurface.scrollTop,
        clientWidth: documentSurface.clientWidth,
        clientHeight: documentSurface.clientHeight
      },
      target,
      marginPx: DOCUMENT_SCROLL_REVEAL_MARGIN_PX,
      alignment: renderedFeedbackScrollAlignment
    })
    if (!adjustment) {
      return
    }

    documentSurface.scrollTo({
      left: adjustment.scrollLeft,
      top: adjustment.scrollTop,
      behavior: 'auto'
    })
  }, [
    previewKind,
    slidesModeController.enabled,
    renderedFeedbackScrollAlignment,
    sourceLensDraft,
    selectedRenderedPositions,
    selectedRenderedSelectionBoxes
  ])

  useEffect(() => {
    if (!hasDocumentInputBridge) {
      return
    }

    const hasNewDocumentFocusRequest =
      handledDocumentFocusRequestRef.current !== documentFocusRequest
    handledDocumentFocusRequestRef.current = documentFocusRequest
    if (hasSourceLensDraft) {
      return
    }

    if (!activeInputBridgePlacement) {
      if (hasNewDocumentFocusRequest) {
        documentSurfaceRef.current?.focus({ preventScroll: true })
        return
      }
      if (!hasDocumentSelectionFeedback) {
        return
      }

      const documentSurface = documentSurfaceRef.current
      if (!documentSurface) {
        return
      }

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
    if (!inputBridge) {
      return
    }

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
    hasDocumentInputBridge,
    inputBridgePageIndex,
    hasDocumentSelectionFeedback,
    documentFocusRequest,
    hasSourceLensDraft,
    activeInputBridgePlacement?.style.left,
    activeInputBridgePlacement?.style.top,
    activeInputBridgePlacement?.style.height
  ])

  return (
    <section
      className="documentSurface"
      aria-label="Document preview"
      data-testid="document-preview"
      data-preview-kind={previewKind}
      data-slides-mode={slidesModeController.enabled ? 'true' : 'false'}
      data-slides-page-index={slidesModePage?.pageIndex}
      onKeyDown={(event) => {
        hideContextChrome()
        onKeyDown?.(event)
      }}
      onCopy={onCopy}
      onCut={onCut}
      onPaste={(event) => {
        hideContextChrome()
        onPaste?.(event)
      }}
      onContextMenu={(event) => {
        if (isInteractiveDocumentControl(event.target)) {
          return
        }
        event.preventDefault()
        onActivateDocumentSurface?.()
        onContextMenu?.()
      }}
      onCompositionStart={(event) => {
        hideContextChrome()
        onCompositionStart?.(event)
      }}
      onCompositionEnd={onCompositionEnd}
      onPointerLeave={() => {
        if (!isBlockMenuExpanded) hideContextChrome()
      }}
      ref={documentSurfaceRef}
      onPointerDown={(event) => {
        if (isInteractiveDocumentControl(event.target)) {
          return
        }

        onActivateDocumentSurface?.()
        const inputBridge = inputBridgeRef.current
        if (inputBridge) {
          inputBridge.focus({ preventScroll: true })
        } else {
          event.currentTarget.focus({ preventScroll: true })
        }
      }}
      tabIndex={previewKind === 'typst' ? 0 : undefined}
    >
      {documentPrefixArea}
      <div className="documentPreviewStage">
      {shouldMountIncrementalSvgRoot ? (
        <div className="typstPreviewStack" style={typstPreviewStackStyle}>
          {shouldMountIncrementalSvgRoot ? (
            <div
              className="typstIncrementalSvgRoot"
              data-testid="typst-incremental-svg-root"
              ref={incrementalSvgRootRef}
              style={incrementalSvgRootStyle}
            />
          ) : null}
          {previewKind === 'typst' && typstPreviewDocumentSize
            ? visibleSvgPages.map((page) => {
            const overlaySelectionBoxes =
              sourceLensDraft?.anchorBoxes ?? selectedRenderedSelectionBoxes
            const visibleSelectionBoxes =
              sourceLensDraft &&
              sourceLensDraft.range.start.offset === sourceLensDraft.range.end.offset
                ? []
                : overlaySelectionBoxes
            const pageSelectionBoxes = visibleSelectionBoxes.filter(
              (box) => box.pageIndex === page.pageIndex
            )
            const sourceLensAnchorBox =
              overlaySelectionBoxes[0]?.pageIndex === page.pageIndex
                ? overlaySelectionBoxes[0]
                : null
            const sourceLensAvoidanceBoxes = sourceLensAnchorBox
              ? createSourceLensAvoidanceBoxes({
                  anchorPage: page,
                  boxes: overlaySelectionBoxes,
                  pages: svgPages
                })
              : []
            const documentInputBridgeStyle =
              activeInputBridgePlacement?.pageIndex === page.pageIndex
                ? activeInputBridgePlacement.style
                : undefined
            const shouldRenderDocumentInputBridge =
              hasDocumentInputBridge && Boolean(documentInputBridgeStyle)
            const typstPageStyle = slidesModePage
              ? createTypstSlidesPageOverlayStyle()
              : createTypstPageOverlayStyle({
                  page,
                  documentSize: typstPreviewDocumentSize
                })

            return (
              <article
                className="typstPage"
                data-page-index={page.pageIndex}
                key={page.pageIndex}
                style={typstPageStyle}
                onPointerDown={(event) => {
                  if (event.button !== 0 || (!onPagePoint && !onPageDragStart)) {
                    return
                  }

                  event.currentTarget.setPointerCapture(event.pointerId)
                  const hit = createDocumentPointerPagePoint(
                    event, page.pageIndex, page.pageSize
                  )
                  const pagePoint = hit.pagePoint
                  pointerContext.showAt(hit)

                  if (!onPageDragStart) {
                    onPagePoint?.(hit)
                    return
                  }

                  onPageDragStart({
                    pageIndex: page.pageIndex,
                    pagePoint,
                    clientPoint: { x: event.clientX, y: event.clientY },
                    shiftKey: event.shiftKey
                  })
                }}
                onPointerMove={(event) => {
                  if (isInteractiveDocumentControl(event.target)) {
                    return
                  }
                  const hit = createDocumentPointerPagePoint(
                    event, page.pageIndex, page.pageSize
                  )
                  const pagePoint = hit.pagePoint
                  if ((event.buttons & 1) !== 1) {
                    pointerContext.showAt(hit)
                    if (isBlockMenuExpanded) return
                    const isCurrentPointNearBlankLine =
                      isDocumentPointNearPosition(hit, blankLinePosition)
                    if (
                      contextChromeEnabled &&
                      !hasDocumentSelectionFeedback &&
                      !isCurrentPointNearBlankLine
                    ) {
                      onPageHover?.(hit)
                    }
                    return
                  }

                  pointerContext.show()

                  onPageDragMove?.({
                    pageIndex: page.pageIndex,
                    pagePoint,
                    clientPoint: { x: event.clientX, y: event.clientY },
                    shiftKey: event.shiftKey
                  })
                }}
                onPointerUp={(event) => {
                  if (event.button !== 0 || (!onPagePoint && !onPageDragEnd)) {
                    return
                  }

                  if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                    event.currentTarget.releasePointerCapture(event.pointerId)
                  }

                  const hit = createDocumentPointerPagePoint(
                    event, page.pageIndex, page.pageSize
                  )
                  const pagePoint = hit.pagePoint
                  pointerContext.showAt(hit)

                  if (!onPageDragEnd) {
                    onPagePoint?.(hit)
                    return
                  }

                  onPageDragEnd({
                    pageIndex: page.pageIndex,
                    pagePoint,
                    clientPoint: { x: event.clientX, y: event.clientY },
                    shiftKey: event.shiftKey
                  })
                }}
                onDoubleClick={(event: ReactMouseEvent<HTMLElement>) => {
                  if (event.button !== 0 || !onPageDoubleClick) {
                    return
                  }

                  onPageDoubleClick(createDocumentPointerPagePoint(
                    event, page.pageIndex, page.pageSize
                  ))
                }}
              >
                {shouldRenderDocumentInputBridge ? (
                  <textarea
                    className="documentInputBridge"
                    data-testid="document-input-bridge"
                    data-composing={isInputBridgeComposing ? 'true' : undefined}
                    ref={inputBridgeRef}
                    aria-label="Document text input"
                    spellCheck={false}
                    autoCapitalize="off"
                    autoCorrect="off"
                    style={documentInputBridgeStyle}
                    onKeyDown={(event) => {
                      event.stopPropagation()
                      hideContextChrome()
                      onKeyDown?.(event)
                    }}
                    onCopy={(event) => {
                      event.stopPropagation()
                      onCopy?.(event)
                    }}
                    onCut={(event) => {
                      event.stopPropagation()
                      onCut?.(event)
                    }}
                    onPaste={(event) => {
                      event.stopPropagation()
                      hideContextChrome()
                      onPaste?.(event)
                    }}
                    onCompositionStart={(event) => {
                      event.stopPropagation()
                      hideContextChrome()
                      cancelInputBridgeCompositionRelease()
                      event.currentTarget.value = ''
                      setCompositionInputBridgePlacement(activeInputBridgePlacement)
                      setIsInputBridgeComposing(true)
                      onCompositionStart?.(event)
                    }}
                    onCompositionEnd={(event) => {
                      event.stopPropagation()
                      scheduleInputBridgeCompositionRelease()
                      onCompositionEnd?.(event)
                    }}
                    onCompositionUpdate={(event) => {
                      event.stopPropagation()
                      onCompositionUpdate?.(event)
                    }}
                    onInput={(event) => {
                      event.stopPropagation()
                      hideContextChrome()
                      const isComposingInput = (event.nativeEvent as InputEvent).isComposing
                      const isCompositionSessionInput =
                        isInputBridgeComposing || isComposingInput
                      onInput?.(event)
                      if (!isCompositionSessionInput) {
                        releaseInputBridgeCompositionPlacement()
                      }
                      if (!onInput && !isCompositionSessionInput) {
                        event.currentTarget.value = ''
                      }
                    }}
                  />
                ) : null}
                {pageSelectionBoxes.map((box, index) => {
                  const overlayBox = createPageOverlaySelectionBox({
                    box,
                    pageSize: page.pageSize
                  })

                  return (
                    <span
                      aria-hidden="true"
                      className="sourceSelectionBox"
                      data-testid="source-selection-box"
                      key={`${box.pageIndex}-${box.x}-${box.y}-${box.width}-${index}`}
                      style={{
                        height: `${overlayBox.heightPercent}%`,
                        left: `${overlayBox.leftPercent}%`,
                        top: `${overlayBox.topPercent}%`,
                        width: `${overlayBox.widthPercent}%`
                      }}
                    />
                  )
                })}
                <DocumentContextChromeLayer
                  pageIndex={page.pageIndex}
                  pageSize={page.pageSize}
                  canShowSelection={pointerContext.canShowSelection}
                  canShowBlock={isBlockMenuExpanded || pointerContext.canShowBlock}
                  canShowBlankLine={pointerContext.canShowBlankLine}
                  canOpenSourceLens={canOpenSourceLens}
                  hasSourceLensDraft={Boolean(sourceLensDraft)}
                  hasContentPasteSession={Boolean(contentPasteSession)}
                  selectionAnchorBox={sourceLensAnchorBox}
                  selectionAvoidanceBoxes={sourceLensAvoidanceBoxes}
                  selectionContext={selectionContext ?? null}
                  hoverTarget={hoverContextTarget ?? null}
                  blankLinePosition={blankLinePosition}
                  selectedVisualStructure={selectedVisualStructure ?? null}
                  onOpenSourceLens={onOpenSourceLens}
                  onFormatSelection={onFormatSelection}
                  onOpenTableEditor={onOpenTableEditor}
                  onOpenMermaidEditor={onOpenMermaidEditor}
                  onBlockCommand={onBlockCommand}
                  onBlockAction={onBlockAction}
                  onBlockMenuExpandedChange={handleBlockMenuExpandedChange}
                  onOpenQuickInsert={onOpenQuickInsert}
                />
                {contentPasteSession &&
                !sourceLensDraft &&
                sourceLensAnchorBox &&
                onSelectContentPasteFormat &&
                onDismissContentPaste ? (
                  <ContentImportPicker
                    session={contentPasteSession}
                    anchorBox={sourceLensAnchorBox}
                    pageSize={page.pageSize}
                    locale={locale}
                    onSelect={onSelectContentPasteFormat}
                    onDismiss={onDismissContentPaste}
                  />
                ) : null}
                {sourceLensDraft &&
                sourceLensAnchorBox &&
                onChangeSourceLensDraft &&
                onCommitSourceLens &&
                onCancelSourceLens &&
                onRequestSourceLensFinish ? (
                  <SourceLensEditor
                    key={createSourceLensDraftSessionKey(sourceLensDraft)}
                    anchorBox={sourceLensAnchorBox}
                    selectionBoxes={sourceLensAvoidanceBoxes}
                    pageSize={page.pageSize}
                    value={sourceLensDraft.value}
                    historyRequest={sourceLensHistoryRequest ?? null}
                    hasOwnedToolFocus={sourceLensOwnedToolActive}
                    initialSelection={sourceLensDraft.initialSelection}
                    triggerKind={sourceLensDraft.triggerKind}
                    canCommit={canCommitSourceLensDraft}
                    languageContext={sourceLensLanguageContext}
                    isLanguageServiceDocumentSynced={
                      isSourceLensLanguageServiceDocumentSynced
                    }
                    languageServiceSession={sourceEditorLanguageServiceSession}
                    diagnosticMarkers={sourceEditorDiagnosticMarkers}
                    onChange={onChangeSourceLensDraft}
                    onCommit={onCommitSourceLens}
                    onCancel={onCancelSourceLens}
                    onRequestFinish={onRequestSourceLensFinish}
                  />
                ) : null}
                {documentWhitespaceHint &&
                whitespaceHintDisplay &&
                whitespaceHintPosition?.pageIndex === page.pageIndex ? (
                  <DocumentWhitespaceHintOverlay
                    hint={documentWhitespaceHint}
                    display={whitespaceHintDisplay}
                    position={whitespaceHintPosition}
                    pageSize={page.pageSize}
                  />
                ) : null}
                {(sourceLensDraft ? [] : selectedRenderedPositions)
                  .filter((position) => position.pageIndex === page.pageIndex)
                  .map((position, index) => {
                    const overlayBox = createPageOverlayCaretBox({
                      position,
                      pageSize: page.pageSize
                    })

                    return (
                      <span
                        aria-hidden="true"
                        className="sourceCaret"
                        data-primary={selectedRenderedPositions[0] === position ? 'true' : 'false'}
                        data-testid="source-caret"
                        key={`${position.pageIndex}-${position.x}-${position.y}-${index}`}
                        style={{
                          height: `${overlayBox.heightPercent}%`,
                          left: `${overlayBox.leftPercent}%`,
                          top: `${overlayBox.topPercent}%`
                        }}
                      />
                    )
                  })}
              </article>
            )
          })
            : null}
        </div>
      ) : null}
      </div>
      <SlidesModeControls controller={slidesModeController} />
      <PreviewFallback
        lines={lines}
        previewKind={previewKind}
        compileStatus={compileStatus}
        compileError={compileError}
      />
    </section>
  )
}
