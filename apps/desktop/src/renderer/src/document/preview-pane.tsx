import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { JSX, KeyboardEvent, MouseEvent as ReactMouseEvent } from 'react'
import { createSourceLensDraftSessionKey } from '../source-lens/model'
import { SourceLensEditor } from '../source-lens/ui'
import { DocumentContextChromeLayer } from './context-chrome-layer'
import {
  createDocumentPointerPagePoint,
  isDocumentPointNearPosition,
  useDocumentContextPointer
} from './use-document-context-pointer'
import { isDocumentDragPastClickTolerance } from './pointer-interaction'
import { ContentImportPicker } from '../clipboard/content-import-picker'
import { DocumentCopyPicker } from '../clipboard/document-copy-picker'
import { createDocumentInputBridgePlacement, type DocumentInputBridgePlacement } from './input-bridge'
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
  DocumentWhitespaceHintOverlay
} from './preview-overlays'
import { isInteractiveDocumentControl, PreviewFallback } from './preview-fallback'
import { SlidesModeControls, useSlidesModeController } from './slides-mode'
import { useSlidesWheelNavigation } from './slides-wheel-navigation'
import { SlidesSpeakerNotes } from './slides-speaker-notes'
import { useDocumentInputFocus } from './use-document-input-focus'
import { useDocumentLinkNavigation } from './use-document-link-navigation'
import { useFilmstripPageReveal } from './use-filmstrip-page-reveal'
import { useSlidesSpeakerNotesPreview } from './use-slides-speaker-notes-preview'
import { useDocumentScrollReveal } from './use-document-scroll-reveal'
import {
  createDocumentCaretTrackKey,
  DocumentCaretOverlay
} from './caret-overlay'
import {
  IncrementalSvgRenderInterruptedError,
  type IncrementalSvgRenderJob,
  type PreviewPaneProps
} from './preview-pane-types'
import { translate } from '../../../shared/locale'
import { DocumentPageRangeOverlays } from './preview-page-range-overlays'
import {
  resolvePreviewPagePointerPoint,
  usePreviewPageDragAutoScroll
} from './preview-page-drag'

export { WorkspaceNoMainDocumentSurface } from './preview-overlays'
export type { ActiveWhitespaceHintDisplay } from './preview-overlays'
export type {
  IncrementalSvgRenderJob,
  PreviewPagePoint,
  PreviewPagePointerPoint
} from './preview-pane-types'

interface PreviewPagePointerSequence {
  pointerId: number
  clientPoint: { x: number; y: number }
  shiftKey: boolean
}

export function PreviewPane({
  svgPages,
  slidesModeController: externalSlidesModeController,
  slidesWorkspace,
  slidesModeEnabled = false,
  slidesModePresenterAvailable = false,
  onEnterSlidesPresenter,
  onExitSlidesMode,
  documentWhitespaceHint,
  documentBlankLineInsertionActive = documentWhitespaceHint?.kind === 'blank-lines',
  whitespaceHintDisplay,
  documentPreambleArea,
  documentFindPanel,
  documentFindOverlayBoxes = [],
  selectedRenderedPositions,
  presentedRenderedPositions = selectedRenderedPositions,
  selectedRenderedSelectionBoxes,
  presentedRenderedSelectionBoxes = selectedRenderedSelectionBoxes,
  documentNodePreviewBoxes = [],
  externalEditTransitionBoxes = [],
  externalEditTransitionPhase = null,
  externalEditTransitionRevealKey = null,
  caretMappingPending = false,
  caretPresentationKey = null,
  selectionMappingPending = false,
  showSelectionSummary = false,
  renderedFeedbackScrollAlignment = 'nearest',
  renderedFeedbackRevealKey,
  sourceLensDraft,
  sourceLensHistoryRequest,
  sourceLensPendingFinish = false,
  sourceLensOwnedToolActive = false,
  contentPasteSession = null,
  documentCopySession = null,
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
  onPageDragCancel,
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
  functionArgumentEditor,
  selectionBlockTarget,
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
  canShrinkSelection = false,
  onExpandSelection,
  onShrinkSelection,
  onOpenTableEditor,
  onOpenMermaidEditor,
  onAskAgent,
  onCopySelection,
  onCutSelection,
  onShowSelectionInNodes,
  onChangeSourceLensDraft,
  onCommitSourceLens,
  onCancelSourceLens,
  onDismissSourceLens,
  onRequestSourceLensFinish,
  onSelectContentPasteFormat,
  onDismissContentPaste,
  onSelectDocumentCopyChoice,
  onDismissDocumentCopy
}: PreviewPaneProps): JSX.Element {
  const documentSurfaceRef = useRef<HTMLElement>(null)
  const pagePointerSequenceRef = useRef<PreviewPagePointerSequence | null>(null)
  const pageDragGestureActiveRef = useRef(false)
  const incrementalSvgRootRef = useRef<HTMLDivElement>(null)
  const incrementalSvgRendererRef = useRef<IncrementalSvgDomRenderer | null>(null)
  const handledIncrementalSvgRenderJobRef = useRef<IncrementalSvgRenderJob | null>(null)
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
  const blankLinePosition = documentBlankLineInsertionActive
    ? (selectedRenderedPositions[0] ?? null)
    : null
  const pointerContext = useDocumentContextPointer({
    enabled: contextChromeEnabled,
    hasSelectionFeedback: hasDocumentSelectionFeedback,
    selectionBoxes: selectedRenderedSelectionBoxes,
    hasSourceLensDraft,
    hasContentPasteSession: Boolean(contentPasteSession),
    blankLinePosition,
    blockTarget: hoverContextTarget ?? null,
    linkTarget: linkEditorTarget ?? null,
    linkEditorExpanded: isLinkEditorExpanded,
    onClearHoverTarget: onClearHoverContext
  })
  const pageDragAutoScroll = usePreviewPageDragAutoScroll({
    documentSurfaceRef,
    pages: svgPages,
    onDragMove: onPageDragMove
  })
  const hideContextChrome = (): void => {
    setIsBlockMenuExpanded(false)
    setIsLinkEditorExpanded(false)
    pointerContext.hide()
  }
  const finishPageDragGesture = (): void => {
    pageDragAutoScroll.stop()
    pagePointerSequenceRef.current = null
    pageDragGestureActiveRef.current = false
    setIsPageDragGestureActive(false)
  }
  const handleBlockMenuExpandedChange = (expanded: boolean): void => {
    setIsBlockMenuExpanded(expanded)
    if (!expanded) onClearHoverContext?.()
  }
  const whitespaceHintPosition =
    sourceLensDraft ||
    showSelectionSummary ||
    !documentWhitespaceHint ||
    pointerContext.hasVisibleChrome
      ? null
      : (selectedRenderedPositions[0] ?? null)
  const typstPreviewDocumentSize = createTypstPreviewDocumentSize(svgPages)
  const localSlidesModeController = useSlidesModeController({
    enabled: slidesModeEnabled && previewKind === 'typst',
    pages: svgPages,
    feedbackPageIndex:
      activeInputBridgePlacement?.pageIndex ??
      sourceLensDraft?.anchorBoxes[0]?.pageIndex ??
      selectedRenderedPositions[0]?.pageIndex ??
      selectedRenderedSelectionBoxes[0]?.pageIndex ??
      null
  })
  const slidesModeController = externalSlidesModeController ?? localSlidesModeController
  const handleSlidesWheel = useSlidesWheelNavigation({
    enabled: slidesModeController.enabled,
    onAction: slidesModeController.applyPageAction
  })
  useFilmstripPageReveal({
    documentSurfaceRef,
    navigation: slidesModeController
  })
  const attachSlidesThumbnailRenderer = slidesWorkspace?.thumbnails.attachRenderer
  const documentLinkNavigation = useDocumentLinkNavigation({
    documentSurfaceRef,
    pages: svgPages,
    slidesModeController,
    onPageFollowLink
  })
  const slidesModePage = slidesModeController.enabled
    ? slidesModeController.currentPage
    : null
  const speakerNotes = useSlidesSpeakerNotesPreview({
    model: slidesWorkspace,
    pageIndex: slidesModePage?.pageIndex
  })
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
    clearRoot = true
  }: {
    clearRoot?: boolean
  } = {}): void => {
    attachSlidesThumbnailRenderer?.(null)
    incrementalSvgRendererRef.current?.dispose({ clearRoot })
    incrementalSvgRendererRef.current = null
    handledIncrementalSvgRenderJobRef.current = null
    incrementalSvgRehydrateRequestKeyRef.current = null
  }

  useEffect(() => {
    return () => {
      cancelInputBridgeCompositionRelease()
      resetIncrementalSvgDomRenderer()
    }
  }, [])

  useEffect(() => {
    attachSlidesThumbnailRenderer?.(incrementalSvgRendererRef.current)
    return () => attachSlidesThumbnailRenderer?.(null)
  }, [attachSlidesThumbnailRenderer])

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
      onIncrementalSvgRenderError(
        incrementalSvgRenderJob.request,
        new Error('Cannot merge an incremental SVG frame without its render session')
      )
      return
    }

    if (handledIncrementalSvgRenderJobRef.current === incrementalSvgRenderJob) {
      return
    }

    let cancelled = false
    let settled = false
    const applyFrame = async (): Promise<void> => {
      const existingRenderer = incrementalSvgRendererRef.current
      const renderer = existingRenderer ??
        (await createIncrementalSvgDomRenderer({
          rootElement,
          performanceObserver: window.__tylinaIncrementalSvgPerformanceObserver
        }))
      if (cancelled) {
        if (!existingRenderer) renderer.dispose()
        return
      }

      incrementalSvgRendererRef.current = renderer
      const renderResult = await renderer.applyFrame(incrementalSvgRenderJob.frame)
      if (cancelled) {
        return
      }

      attachSlidesThumbnailRenderer?.(renderer)
      settled = true
      handledIncrementalSvgRenderJobRef.current = incrementalSvgRenderJob
      incrementalSvgRehydrateRequestKeyRef.current = null
      onIncrementalSvgRenderResult(
        incrementalSvgRenderJob.request,
        createIncrementalSvgRenderStateResult(renderResult)
      )
    }

    void applyFrame().catch((error) => {
      if (!cancelled) {
        settled = true
        resetIncrementalSvgDomRenderer({ clearRoot: false })
        onIncrementalSvgRenderError(incrementalSvgRenderJob.request, error)
      }
    })

    return () => {
      cancelled = true
      if (!settled) {
        onIncrementalSvgRenderError(
          incrementalSvgRenderJob.request,
          new IncrementalSvgRenderInterruptedError()
        )
      }
    }
  }, [
    incrementalSvgRenderJob,
    attachSlidesThumbnailRenderer,
    onIncrementalSvgRenderResult,
    onIncrementalSvgRenderError,
    onIncrementalSvgRendererReset,
    slidesModeController.enabled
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

  const handleDocumentScroll = useDocumentScrollReveal({
    documentSurfaceRef,
    previewKind,
    slidesModeEnabled: slidesModeController.enabled,
    alignment: renderedFeedbackScrollAlignment,
    feedbackRevealKey: renderedFeedbackRevealKey,
    externalEditTransitionBoxes,
    externalEditTransitionRevealKey,
    caretMappingPending,
    selectionMappingPending,
    sourceLensDraft,
    selectedRenderedPositions,
    selectedRenderedSelectionBoxes,
    documentFindOverlayBoxes
  })

  useDocumentInputFocus({
    documentSurfaceRef,
    inputBridgeRef,
    handledDocumentFocusRequestRef,
    documentFocusRequest,
    hasDocumentInputBridge,
    hasDocumentSelectionFeedback,
    hasSourceLensDraft,
    inputBridgePageIndex,
    visibleDocumentPageIndex: slidesModePage?.pageIndex,
    activeInputBridgePlacement
  })

  return (
    <section
      className="documentSurface"
      aria-label={translate(locale, 'document.preview')}
      data-testid="document-preview"
      data-preview-kind={previewKind}
      data-slides-mode={slidesModeController.enabled ? 'true' : 'false'}
      data-slides-page-index={slidesModePage?.pageIndex}
      onScroll={handleDocumentScroll}
      onWheel={(event) => {
        if (isInteractiveDocumentControl(event.target)) return
        handleSlidesWheel(event)
      }}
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
      {documentFindPanel}
      {documentPreambleArea}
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
                  pageDragAutoScroll.stop()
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
                  const pointer = {
                    clientPoint: { x: event.clientX, y: event.clientY },
                    shiftKey: event.shiftKey
                  }
                  const dragHit = resolvePreviewPagePointerPoint({
                    documentSurface: documentSurfaceRef.current,
                    pages: svgPages,
                    ...pointer
                  }) ?? {
                    ...hit,
                    ...pointer
                  }
                  if (
                    pointerSequence?.pointerId === event.pointerId &&
                    !pageDragGestureActiveRef.current &&
                    isDocumentDragPastClickTolerance(pointerSequence, pointer)
                  ) {
                    pageDragGestureActiveRef.current = true
                    setIsPageDragGestureActive(true)
                    hideContextChrome()
                    pageDragAutoScroll.start(pointer)
                  } else if (pageDragGestureActiveRef.current) {
                    pointerContext.hide()
                    pageDragAutoScroll.updatePointer(pointer)
                  } else {
                    pointerContext.show()
                  }

                  onPageDragMove?.(dragHit)
                }}
                onPointerUp={(event) => {
                  if (documentLinkNavigation.end(event, page.pageIndex, page.pageSize)) return
                  if (event.button !== 0 || (!onPagePoint && !onPageDragEnd)) {
                    return
                  }

                  if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                    event.currentTarget.releasePointerCapture(event.pointerId)
                  }

                  const fallbackHit = createDocumentPointerPagePoint(
                    event, page.pageIndex, page.pageSize
                  )
                  const pointer = {
                    clientPoint: { x: event.clientX, y: event.clientY },
                    shiftKey: event.shiftKey
                  }
                  const hit = resolvePreviewPagePointerPoint({
                    documentSurface: documentSurfaceRef.current,
                    pages: svgPages,
                    ...pointer
                  }) ?? {
                    ...fallbackHit,
                    ...pointer
                  }
                  if (!onPageDragEnd) {
                    finishPageDragGesture()
                    pointerContext.showAt(hit)
                    onPagePoint?.(hit)
                    return
                  }

                  const pointerSequence = pagePointerSequenceRef.current
                  pageDragAutoScroll.stop()
                  const dragEnd = onPageDragEnd(hit)
                  void dragEnd.finally(() => {
                    if (pagePointerSequenceRef.current !== pointerSequence) return
                    finishPageDragGesture()
                    pointerContext.showAt(hit)
                  })
                }}
                onPointerCancel={(event) => {
                  documentLinkNavigation.cancel(event.pointerId)
                  finishPageDragGesture()
                  onPageDragCancel?.()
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
                    aria-label={translate(locale, 'document.textInput')}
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
                      onInput?.(event)
                      if (!isComposingInput) {
                        releaseInputBridgeCompositionPlacement()
                      }
                      if (!onInput && !isComposingInput) {
                        event.currentTarget.value = ''
                      }
                    }}
                  />
                ) : null}
                <DocumentPageRangeOverlays
                  pageIndex={page.pageIndex}
                  pageSize={page.pageSize}
                  findBoxes={documentFindOverlayBoxes}
                  nodeBoxes={documentNodePreviewBoxes}
                  selectionBoxes={visibleSelectionBoxes}
                  externalEditTransitionBoxes={externalEditTransitionBoxes}
                  externalEditTransitionPhase={externalEditTransitionPhase}
                  externalEditTransitionRevealKey={externalEditTransitionRevealKey}
                />
                <DocumentContextChromeLayer
                  pageIndex={page.pageIndex}
                  pageSize={page.pageSize}
                  canShowSelection={
                    !isPageDragGestureActive && pointerContext.canShowSelection
                  }
                  canShowSelectionSummary={
                    !isPageDragGestureActive && showSelectionSummary
                  }
                  canShowBlock={isBlockMenuExpanded || pointerContext.canShowBlock}
                  canShowBlankLine={pointerContext.canShowBlankLine}
                  canShowLink={pointerContext.canShowLink}
                  canOpenSourceLens={canOpenSourceLens}
                  sourceLensDraft={sourceLensDraft}
                  hasContentPasteSession={Boolean(contentPasteSession)}
                  selectionAnchorBox={sourceLensAnchorBox}
                  selectionAvoidanceBoxes={sourceLensAvoidanceBoxes}
                  selectionContext={selectionContext ?? null}
                  functionArgumentEditor={functionArgumentEditor}
                  onSelectionInteractionChange={
                    pointerContext.setSelectionInteractionActive
                  }
                  onChangeSourceLensDraft={onChangeSourceLensDraft}
                  onRequestSourceLensFinish={onRequestSourceLensFinish}
                  onCancelSourceLens={onCancelSourceLens}
                  selectionBlockTarget={selectionBlockTarget ?? null}
                  hoverTarget={hoverContextTarget ?? null}
                  linkEditorTarget={linkEditorTarget ?? null}
                  blankLinePosition={blankLinePosition}
                  selectedVisualStructure={selectedVisualStructure ?? null}
                  onOpenSourceLens={onOpenSourceLens}
                  onFormatSelection={onFormatSelection}
                  onTextColorSelection={onTextColorSelection}
                  canShrinkSelection={canShrinkSelection}
                  onExpandSelection={onExpandSelection}
                  onShrinkSelection={onShrinkSelection}
                  onOpenTableEditor={onOpenTableEditor}
                  onOpenMermaidEditor={onOpenMermaidEditor}
                  onAskAgent={onAskAgent}
                  onCopySelection={onCopySelection}
                  onCutSelection={onCutSelection}
                  onShowSelectionInNodes={onShowSelectionInNodes}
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
                {documentCopySession &&
                !sourceLensDraft &&
                sourceLensAnchorBox &&
                onSelectDocumentCopyChoice &&
                onDismissDocumentCopy ? (
                  <DocumentCopyPicker
                    session={documentCopySession}
                    anchorBox={sourceLensAnchorBox}
                    pageSize={page.pageSize}
                    locale={locale}
                    onSelect={onSelectDocumentCopyChoice}
                    onDismiss={onDismissDocumentCopy}
                  />
                ) : null}
                {sourceLensDraft &&
                sourceLensDraft.presentation !== 'inline-function-argument' &&
                sourceLensAnchorBox &&
                onChangeSourceLensDraft &&
                onCommitSourceLens &&
                onCancelSourceLens &&
                onDismissSourceLens &&
                onRequestSourceLensFinish ? (
                  <SourceLensEditor
                    key={createSourceLensDraftSessionKey(sourceLensDraft)}
                    anchorBox={sourceLensAnchorBox}
                    selectionBoxes={sourceLensAvoidanceBoxes}
                    pageSize={page.pageSize}
                    value={sourceLensDraft.value}
                    historyRequest={sourceLensHistoryRequest ?? null}
                    pendingFinish={sourceLensPendingFinish}
                    planningFailed={sourceLensDraft.planningFailure === true}
                    hasOwnedToolFocus={sourceLensOwnedToolActive}
                    initialSelection={sourceLensDraft.initialSelection}
                    initialHistoryValue={sourceLensDraft.initialHistoryValue}
                    initialHistorySelection={sourceLensDraft.initialHistorySelection}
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
                    onDismiss={onDismissSourceLens}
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
                {(sourceLensDraft ? [] : presentedRenderedPositions)
                  .filter((position) => position.pageIndex === page.pageIndex)
                  .map((position, index) => {
                    const primary = presentedRenderedPositions[0] === position

                    return (
                      <DocumentCaretOverlay
                        key={createDocumentCaretTrackKey({
                          position,
                          index,
                          primary
                        })}
                        mappingPending={caretMappingPending}
                        pageSize={page.pageSize}
                        position={position}
                        presentationKey={caretPresentationKey}
                        primary={primary}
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
      {slidesWorkspace && slidesModeController.enabled
        ? (
            <SlidesSpeakerNotes
              createRequest={speakerNotes.createRequest}
              model={slidesWorkspace}
              visible={speakerNotes.visible}
            />
          )
        : null}
      <SlidesModeControls
        controller={slidesModeController}
        presenterAvailable={slidesModePresenterAvailable}
        speakerNotes={speakerNotes.controls}
        onEnterPresenter={onEnterSlidesPresenter}
        onExit={onExitSlidesMode}
      />
      <PreviewFallback
        previewKind={previewKind}
        compileStatus={compileStatus}
        compileError={compileError}
      />
    </section>
  )
}
