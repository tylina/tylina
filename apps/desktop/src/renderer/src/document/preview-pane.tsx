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
import type {
  DocumentContext,
  DocumentLinkTarget,
  SourceCommandKind
} from '@tylina/document-intelligence'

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
import type {
  SelectedVisualStructure,
  SelectionFormatCommand
} from './selection-toolbar'
import type { DocumentBlockContextAction } from './context-chrome'
import { DocumentContextChromeLayer } from './context-chrome-layer'
import type { DocumentContextChromeTarget } from './use-document-context-chrome'
import type { DocumentLinkEditorTarget } from './use-document-link-editor'
import {
  createDocumentPointerPagePoint,
  isDocumentPointNearPosition,
  useDocumentContextPointer,
  type DocumentPointerPagePoint
} from './use-document-context-pointer'
import { isDocumentDragPastClickTolerance } from './pointer-interaction'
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
import { useDocumentInputFocus } from './use-document-input-focus'
import { useDocumentLinkNavigation } from './use-document-link-navigation'

export { WorkspaceNoMainDocumentSurface } from './preview-overlays'
export type { ActiveWhitespaceHintDisplay } from './preview-overlays'

export interface PreviewPagePoint extends DocumentPointerPagePoint {}

export interface PreviewPagePointerPoint extends PreviewPagePoint {
  clientPoint: { x: number; y: number }
  shiftKey: boolean
}

interface PreviewPagePointerSequence {
  pointerId: number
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
  slidesModePresenterAvailable = false,
  onEnterSlidesPresenter,
  onExitSlidesMode,
  documentWhitespaceHint,
  whitespaceHintDisplay,
  documentPrefixArea,
  selectedRenderedPositions,
  selectedRenderedSelectionBoxes,
  presentedRenderedSelectionBoxes = selectedRenderedSelectionBoxes,
  selectionMappingPending = false,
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
  onPageFollowLink,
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
  linkEditorTarget,
  onPageHover,
  onClearHoverContext,
  onBlockCommand,
  onBlockAction,
  onCommitLinkEdit,
  onOpenQuickInsert,
  selectedVisualStructure,
  onFormatSelection,
  onTextColorSelection,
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
  slidesModePresenterAvailable?: boolean
  onEnterSlidesPresenter?: (pageOrdinal: number) => void
  onExitSlidesMode?: () => void
  documentWhitespaceHint: DocumentWhitespaceHint | null
  whitespaceHintDisplay: ActiveWhitespaceHintDisplay | null
  documentPrefixArea?: ReactNode
  selectedRenderedPositions: EditorState['selectedRenderedPositions']
  selectedRenderedSelectionBoxes: EditorState['selectedRenderedSelectionBoxes']
  presentedRenderedSelectionBoxes?: EditorState['selectedRenderedSelectionBoxes']
  selectionMappingPending?: boolean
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
  onPageFollowLink?: (hit: PreviewPagePoint) => Promise<DocumentLinkTarget | null>
  onPageDragStart?: (hit: PreviewPagePointerPoint) => void
  onPageDragMove?: (hit: PreviewPagePointerPoint) => void
  onPageDragEnd?: (hit: PreviewPagePointerPoint) => Promise<void>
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
  linkEditorTarget?: DocumentLinkEditorTarget | null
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
  onCommitLinkEdit?: (model: DocumentLinkEditorTarget['inspection']['model']) => Promise<boolean>
  onOpenQuickInsert?: () => void
  selectedVisualStructure?: SelectedVisualStructure | null
  onFormatSelection?: (command: SelectionFormatCommand) => void
  onTextColorSelection?: (color: string) => void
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
  const pagePointerSequenceRef = useRef<PreviewPagePointerSequence | null>(null)
  const pageDragGestureActiveRef = useRef(false)
  const incrementalSvgRootRef = useRef<HTMLDivElement>(null)
  const incrementalSvgRendererRef = useRef<IncrementalSvgDomRenderer | null>(null)
  const incrementalSvgRenderJobKeyRef = useRef<string | null>(null)
  const incrementalSvgRehydrateRequestKeyRef = useRef<string | null>(null)
  const inputBridgeRef = useRef<HTMLTextAreaElement>(null)
  const handledDocumentFocusRequestRef = useRef(0)
  const inputBridgeCompositionReleaseFrameRef = useRef<number | null>(null)
  const [isInputBridgeComposing, setIsInputBridgeComposing] = useState(false)
  const [isPageDragGestureActive, setIsPageDragGestureActive] = useState(false)
  const [isBlockMenuExpanded, setIsBlockMenuExpanded] = useState(false)
  const [isLinkEditorExpanded, setIsLinkEditorExpanded] = useState(false)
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
  const hasDocumentSelectionFeedback =
    selectedRenderedSelectionBoxes.length > 0 || selectionMappingPending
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
    linkTarget: linkEditorTarget ?? null,
    linkEditorExpanded: isLinkEditorExpanded,
    onClearHoverTarget: onClearHoverContext
  })
  const hideContextChrome = (): void => {
    setIsBlockMenuExpanded(false)
    setIsLinkEditorExpanded(false)
    pointerContext.hide()
  }
  const finishPageDragGesture = (): void => {
    pagePointerSequenceRef.current = null
    pageDragGestureActiveRef.current = false
    setIsPageDragGestureActive(false)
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
      selectedRenderedSelectionBoxes[0]?.pageIndex ??
      null
  })
  const documentLinkNavigation = useDocumentLinkNavigation({
    documentSurfaceRef,
    pages: svgPages,
    slidesModeController,
    onPageFollowLink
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

  useDocumentInputFocus({
    documentSurfaceRef,
    inputBridgeRef,
    handledDocumentFocusRequestRef,
    documentFocusRequest,
    hasDocumentInputBridge,
    hasDocumentSelectionFeedback,
    hasSourceLensDraft,
    inputBridgePageIndex,
    activeInputBridgePlacement
  })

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
        if (!isBlockMenuExpanded && !isLinkEditorExpanded) hideContextChrome()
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
              sourceLensDraft?.anchorBoxes ?? presentedRenderedSelectionBoxes
            const interactionSelectionBoxes =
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
              interactionSelectionBoxes[0]?.pageIndex === page.pageIndex
                ? interactionSelectionBoxes[0]
                : null
            const sourceLensAvoidanceBoxes = sourceLensAnchorBox
              ? createSourceLensAvoidanceBoxes({
                  anchorPage: page,
                  boxes: interactionSelectionBoxes,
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
                  if (documentLinkNavigation.begin(event)) return
                  if (event.button !== 0 || (!onPagePoint && !onPageDragStart)) {
                    return
                  }

                  event.currentTarget.setPointerCapture(event.pointerId)
                  pagePointerSequenceRef.current = onPageDragStart
                    ? {
                        pointerId: event.pointerId,
                        clientPoint: { x: event.clientX, y: event.clientY },
                        shiftKey: event.shiftKey
                      }
                    : null
                  pageDragGestureActiveRef.current = false
                  setIsPageDragGestureActive(false)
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
                  if (documentLinkNavigation.owns(event.pointerId)) return
                  if (isInteractiveDocumentControl(event.target)) {
                    return
                  }
                  const hit = createDocumentPointerPagePoint(
                    event, page.pageIndex, page.pageSize
                  )
                  const pagePoint = hit.pagePoint
                  if ((event.buttons & 1) !== 1) {
                    pointerContext.showAt(hit)
                    if (isBlockMenuExpanded || isLinkEditorExpanded) return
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

                  const pointerSequence = pagePointerSequenceRef.current
                  if (
                    pointerSequence?.pointerId === event.pointerId &&
                    !pageDragGestureActiveRef.current &&
                    isDocumentDragPastClickTolerance(pointerSequence, {
                      clientPoint: { x: event.clientX, y: event.clientY },
                      shiftKey: event.shiftKey
                    })
                  ) {
                    pageDragGestureActiveRef.current = true
                    setIsPageDragGestureActive(true)
                    hideContextChrome()
                  } else if (pageDragGestureActiveRef.current) {
                    pointerContext.hide()
                  } else {
                    pointerContext.show()
                  }

                  onPageDragMove?.({
                    pageIndex: page.pageIndex,
                    pagePoint,
                    clientPoint: { x: event.clientX, y: event.clientY },
                    shiftKey: event.shiftKey
                  })
                }}
                onPointerUp={(event) => {
                  if (documentLinkNavigation.end(event, page.pageIndex, page.pageSize)) return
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
                  if (!onPageDragEnd) {
                    finishPageDragGesture()
                    pointerContext.showAt(hit)
                    onPagePoint?.(hit)
                    return
                  }

                  const dragEnd = onPageDragEnd({
                    pageIndex: page.pageIndex,
                    pagePoint,
                    clientPoint: { x: event.clientX, y: event.clientY },
                    shiftKey: event.shiftKey
                  })
                  void dragEnd.finally(() => {
                    finishPageDragGesture()
                    pointerContext.showAt(hit)
                  })
                }}
                onPointerCancel={(event) => {
                  documentLinkNavigation.cancel(event.pointerId)
                  finishPageDragGesture()
                  pointerContext.hide()
                }}
                onDoubleClick={(event: ReactMouseEvent<HTMLElement>) => {
                  if (event.button !== 0 || event.metaKey || event.ctrlKey || !onPageDoubleClick) {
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
                      data-primary={visibleSelectionBoxes[0] === box ? 'true' : 'false'}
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
                  canShowSelection={
                    !isPageDragGestureActive && pointerContext.canShowSelection
                  }
                  canShowBlock={isBlockMenuExpanded || pointerContext.canShowBlock}
                  canShowBlankLine={pointerContext.canShowBlankLine}
                  canShowLink={pointerContext.canShowLink}
                  canOpenSourceLens={canOpenSourceLens}
                  hasSourceLensDraft={Boolean(sourceLensDraft)}
                  hasContentPasteSession={Boolean(contentPasteSession)}
                  selectionAnchorBox={sourceLensAnchorBox}
                  selectionAvoidanceBoxes={sourceLensAvoidanceBoxes}
                  selectionContext={selectionContext ?? null}
                  hoverTarget={hoverContextTarget ?? null}
                  linkEditorTarget={linkEditorTarget ?? null}
                  blankLinePosition={blankLinePosition}
                  selectedVisualStructure={selectedVisualStructure ?? null}
                  onOpenSourceLens={onOpenSourceLens}
                  onFormatSelection={onFormatSelection}
                  onTextColorSelection={onTextColorSelection}
                  onOpenTableEditor={onOpenTableEditor}
                  onOpenMermaidEditor={onOpenMermaidEditor}
                  onBlockCommand={onBlockCommand}
                  onBlockAction={onBlockAction}
                  onBlockMenuExpandedChange={handleBlockMenuExpandedChange}
                  onCommitLinkEdit={onCommitLinkEdit}
                  onLinkEditorExpandedChange={setIsLinkEditorExpanded}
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
      <SlidesModeControls
        controller={slidesModeController}
        presenterAvailable={slidesModePresenterAvailable}
        onEnterPresenter={onEnterSlidesPresenter}
        onExit={onExitSlidesMode}
      />
      <PreviewFallback
        lines={lines}
        previewKind={previewKind}
        compileStatus={compileStatus}
        compileError={compileError}
      />
    </section>
  )
}
