import { useEffect, useRef, useState } from 'react'
import type {
  ClipboardEvent as ReactClipboardEvent,
  CompositionEvent as ReactCompositionEvent,
  CSSProperties as ReactCSSProperties,
  FormEvent as ReactFormEvent,
  JSX,
  KeyboardEvent,
  MouseEvent as ReactMouseEvent
} from 'react'

import {
  resolveSourceRangeForHit as resolveHitWithProvider,
  type SourceRange
} from '@tylina/document-intelligence'

import {
  TYLINA_RENDERED_EVENT,
  activateDocumentEditingSurface,
  activateSourceEditingSurface,
  applyDocumentBackspace,
  applyDocumentCompositionCancel,
  applyDocumentCaretMove,
  applyDocumentCompositionCommit,
  applyDocumentCompositionPreview,
  applyDocumentCut,
  applyDocumentDelete,
  applyDocumentDragSelection,
  applyDocumentDoubleClickSelection,
  applyDocumentInsertLineBelow,
  applyDocumentPaste,
  applyDocumentSelectionMove,
  applyDocumentShiftClickSelection,
  applyDocumentTextInput,
  applyEditorHistoryRedo,
  applyEditorHistoryUndo,
  applyRenderedSvgPages,
  applySelectedRenderedPositions,
  applySelectedRenderedSelectionBoxes,
  applySelectedSourceRange,
  applySelectionLadderExpansion,
  applySelectionLadderShrink,
  applySourceLensPreviewDraft,
  canApplyResolvedDocumentDragSelection,
  canResolveSelectedRenderedCaret,
  canResolveSelectedRenderedSelection,
  cancelSourceLensPreviewDraft,
  commitSourceLensPreviewDraft,
  createPageOverlayCaretBox,
  createPageOverlaySelectionBox,
  createPagePointFromClientPoint,
  createEditorCompileDelayMs,
  createEditorCompileRequestKey,
  createEditorCompileWorkspace,
  createDocumentArrowStructureBoundaryProbeOffset,
  createInitialEditorState,
  createInitialLoadingEditorState,
  createRenderedEventDetail,
  createRenderedHitForPagePoint,
  createSelectedSourceText,
  createSelectedWorkspaceSourceText,
  createSourcePaneState,
  createSourcePaneSelectionScrollTop,
  createSourceRangeBetweenSourceRanges,
  createCompileErrorSummary,
  createSourceRangeForSelection,
  createSourceSelectionForRange,
  emitRenderedEvent,
  markEditorCompileFailed,
  markEditorCompiling,
  pickDocumentArrowStructureBoundaryRange,
  pickDocumentBackspaceStructureBoundaryRange,
  pickDocumentDeleteStructureBoundaryRange,
  setEditorMode,
  shouldProbeDocumentArrowStructureBoundary,
  shouldProbeDocumentBackspaceStructureBoundary,
  shouldProbeDocumentDeleteStructureBoundary,
  shouldOpenDocumentSelectionLensOnEnter,
  shouldRenderDocumentSourceSelectionRange,
  updateEditorSourceFile,
  type DocumentArrowDirection,
  type EditorState,
  type Mode,
  type SourceSelection
} from './editor-state'
import {
  createCodeTriggerSourceLensDraft,
  createInlineMathTriggerSourceLensDraft,
  createLabelTriggerSourceLensDraft,
  createReferenceTriggerSourceLensDraft,
  type SourceLensDraft
} from './source-lens'
import { SourceLensButton, SourceLensEditor } from './source-lens-ui'

const nextProductMode: Record<Mode, Mode> = {
  document: 'split',
  source: 'split',
  split: 'document'
}

const modeIcon: Record<Mode, string> = {
  document: 'D',
  source: '{}',
  split: '||'
}

interface PreviewPagePoint {
  pageIndex: number
  pagePoint: { x: number; y: number }
}

interface PreviewPagePointerPoint extends PreviewPagePoint {
  clientPoint: { x: number; y: number }
  shiftKey: boolean
}

interface DocumentDragAnchor extends PreviewPagePointerPoint {
  renderGeneration: number
  sourceRevision: number
}

const DOCUMENT_DRAG_CLICK_TOLERANCE_PX = 4

export function App(): JSX.Element {
  const documentIntelligence = window.tylina?.documentIntelligence
  const [editorState, setEditorState] = useState<EditorState>(() =>
    documentIntelligence ? createInitialLoadingEditorState() : createInitialEditorState()
  )
  const editorStateRef = useRef(editorState)
  editorStateRef.current = editorState
  const [sourceLensDraft, setSourceLensDraft] = useState<SourceLensDraft | null>(null)
  const [sourceLensFocusReturnRequest, setSourceLensFocusReturnRequest] = useState(0)
  const documentDragAnchorRef = useRef<DocumentDragAnchor | null>(null)
  const documentDragRequestIdRef = useRef(0)
  const documentDragLastAppliedRequestIdRef = useRef(0)
  const documentCompositionCommitTextRef = useRef<string | null>(null)
  const documentCompositionJustEndedRef = useRef(false)
  const isProviderUnavailable = !documentIntelligence
  const sourceSelection = createSourceSelectionForRange({
    source: editorState.source,
    mainFilePath: editorState.workspace.mainFilePath,
    selectedSourceRange: editorState.selectedSourceRange
  })
  const isDocumentEditingSurfaceActive =
    editorState.mode === 'document' ||
    (editorState.mode === 'split' && editorState.activeEditingSurface === 'document')
  const canHandleDocumentKeys =
    isDocumentEditingSurfaceActive &&
    Boolean(documentIntelligence) &&
    editorState.preview.kind === 'typst'
  const canEditDocument =
    isDocumentEditingSurfaceActive &&
    Boolean(documentIntelligence && sourceSelection) &&
    editorState.preview.kind === 'typst'
  const selectedSourceText = createSelectedSourceText({
    source: editorState.source,
    mainFilePath: editorState.workspace.mainFilePath,
    selectedSourceRange: editorState.selectedSourceRange
  })
  const selectedWorkspaceSourceText = createSelectedWorkspaceSourceText({
    workspace: editorState.workspace,
    selectedSourceRange: editorState.selectedSourceRange
  })
  const sourcePaneState = createSourcePaneState(editorState)
  const canCopyDocument = isDocumentEditingSurfaceActive && Boolean(selectedSourceText)
  const canCutDocument = canEditDocument && Boolean(selectedSourceText)
  const canOpenSourceLens =
    isDocumentEditingSurfaceActive &&
    Boolean(
      documentIntelligence &&
        selectedWorkspaceSourceText &&
        editorState.selectedRenderedSelectionBoxes.length > 0
    )
  const hasSourceLensPreviewDraft =
    editorState.pendingSourcePatch?.kind === 'source-lens-preview'
  const hasSuccessfulSourceLensPreviewDraft =
    hasSourceLensPreviewDraft &&
    editorState.compileStatus === 'success' &&
    editorState.preview.snapshot.sourceRevision === editorState.workspace.sourceRevision + 1
  const canCommitSourceLensDraft =
    Boolean(sourceLensDraft) &&
    (!hasSourceLensPreviewDraft || hasSuccessfulSourceLensPreviewDraft)
  const sourceLensError =
    sourceLensDraft && hasSourceLensPreviewDraft && editorState.compileStatus === 'failed'
      ? editorState.compileError
      : null
  const compileRequestKey = createEditorCompileRequestKey(editorState)
  const shouldShowCompileNotice =
    editorState.compileStatus === 'failed' &&
    editorState.compileError &&
    !(sourceLensDraft && hasSourceLensPreviewDraft)

  useEffect(() => {
    emitRenderedEvent(window, createRenderedEventDetail(editorState))
  }, [editorState])

  useEffect(() => {
    if (!sourceLensDraft) {
      return
    }

    if (
      !isDocumentEditingSurfaceActive ||
      editorState.workspace.sourceRevision !== sourceLensDraft.sourceRevision ||
      !isSameSourceRange(editorState.selectedSourceRange, sourceLensDraft.range)
    ) {
      setEditorState((currentState) => cancelSourceLensPreviewDraft(currentState))
      setSourceLensDraft(null)
    }
  }, [
    editorState.mode,
    editorState.activeEditingSurface,
    editorState.workspace.sourceRevision,
    editorState.selectedSourceRange?.filePath,
    editorState.selectedSourceRange?.start.offset,
    editorState.selectedSourceRange?.end.offset,
    sourceLensDraft
  ])

  useEffect(() => {
    if (!documentIntelligence) {
      return
    }

    const workspace = createEditorCompileWorkspace(editorState)
    const sourceRevision = workspace.sourceRevision
    const requestKey = createEditorCompileRequestKey(editorState)
    const compileDelayMs = createEditorCompileDelayMs(editorState)
    let cancelled = false
    let compileTimeoutId: number | null = null

    const compile = (): void => {
      setEditorState((currentState) =>
        createEditorCompileRequestKey(currentState) === requestKey &&
        createEditorCompileWorkspace(currentState).sourceRevision === sourceRevision
          ? markEditorCompiling(currentState)
          : currentState
      )

      void documentIntelligence
        .compileToSvgPages({ workspace })
        .then((pages) => {
          if (cancelled) {
            return
          }

          setEditorState((currentState) =>
            createEditorCompileRequestKey(currentState) === requestKey &&
            createEditorCompileWorkspace(currentState).sourceRevision === sourceRevision
              ? applyRenderedSvgPages(currentState, pages)
              : currentState
          )
        })
        .catch((error) => {
          if (cancelled) {
            return
          }

          setEditorState((currentState) =>
            createEditorCompileRequestKey(currentState) === requestKey &&
            createEditorCompileWorkspace(currentState).sourceRevision === sourceRevision
              ? markEditorCompileFailed(currentState, createCompileErrorSummary(error))
              : currentState
          )
        })
    }

    if (compileDelayMs > 0) {
      compileTimeoutId = window.setTimeout(compile, compileDelayMs)
    } else {
      compile()
    }

    return () => {
      cancelled = true
      if (compileTimeoutId !== null) {
        window.clearTimeout(compileTimeoutId)
      }
    }
  }, [documentIntelligence, compileRequestKey])

  useEffect(() => {
    if (!documentIntelligence) {
      return
    }

    const shouldResolveCaret = canResolveSelectedRenderedCaret(editorState)
    const shouldResolveSelection = canResolveSelectedRenderedSelection(editorState)
    if (!shouldResolveCaret && !shouldResolveSelection) {
      return
    }

    const workspace = createEditorCompileWorkspace(editorState)
    const mappingRequestKey = createEditorCompileRequestKey(editorState)
    const selectedRange = editorState.selectedSourceRange
    const selectedSource =
      workspace.files[selectedRange.filePath]?.contents ?? editorState.source
    let cancelled = false

    const renderedMappingPromise = shouldResolveSelection
      ? shouldRenderDocumentSourceSelectionRange(selectedRange, selectedSource)
        ? documentIntelligence
            .renderedSelectionBoxesForSourceRange({
              workspace,
              filePath: selectedRange.filePath,
              startOffset: selectedRange.start.offset,
              endOffset: selectedRange.end.offset
            })
            .then((boxes) => ({
              kind: 'selection' as const,
              boxes
            }))
        : Promise.resolve({
            kind: 'selection' as const,
            boxes: []
          })
      : documentIntelligence
          .renderedPositionsForSourceOffset({
            workspace,
            filePath: selectedRange.filePath,
            offset: selectedRange.start.offset
          })
          .then((positions) => ({
            kind: 'caret' as const,
            positions: positions.filter((position) => position.kind === 'text')
          }))

    void renderedMappingPromise
      .then((result) => {
        if (cancelled) {
          return
        }

        setEditorState((currentState) => {
          if (
            createEditorCompileRequestKey(currentState) !== mappingRequestKey ||
            createEditorCompileWorkspace(currentState).renderGeneration !==
              workspace.renderGeneration ||
            createEditorCompileWorkspace(currentState).sourceRevision !==
              workspace.sourceRevision ||
            currentState.compileStatus !== 'success' ||
            currentState.preview.kind !== 'typst' ||
            !isSameSourceRange(currentState.selectedSourceRange, selectedRange)
          ) {
            return currentState
          }

          if (result.kind === 'selection') {
            return applySelectedRenderedSelectionBoxes(currentState, result.boxes)
          }

          return applySelectedRenderedPositions(currentState, result.positions)
        })
      })
      .catch(() => undefined)

    return () => {
      cancelled = true
    }
  }, [
    documentIntelligence,
    editorState.compileStatus,
    editorState.preview.kind,
    Boolean(editorState.pendingSourcePatch),
    createEditorCompileRequestKey(editorState),
    editorState.workspace.renderGeneration,
    editorState.workspace.sourceRevision,
    editorState.selectedSourceRange?.filePath,
    editorState.selectedSourceRange?.start.offset,
    editorState.selectedSourceRange?.end.offset
  ])

  return (
    <main
      className={`app mode-${editorState.mode}`}
      data-testid="tylina-root"
      data-preview-kind={editorState.preview.kind}
      data-compile-status={editorState.compileStatus}
      data-provider-status={isProviderUnavailable ? 'unavailable' : 'available'}
      data-rendered-event={TYLINA_RENDERED_EVENT}
    >
      <button
        className="modeButton"
        type="button"
        title={`Current mode: ${editorState.mode}. Click to switch.`}
        aria-label={`Switch editor mode. Current mode: ${editorState.mode}.`}
        onClick={() =>
          setEditorState((currentState) =>
            setEditorMode(currentState, nextProductMode[currentState.mode])
          )
        }
      >
        {modeIcon[editorState.mode]}
      </button>

      {shouldShowCompileNotice ? (
        <div className="compileNotice" data-testid="compile-notice" role="status">
          <strong>Compile failed</strong>
          <span>{editorState.compileError}</span>
        </div>
      ) : null}

      {isProviderUnavailable ? (
        <div
          className="providerNotice"
          data-testid="provider-notice"
          role="status"
          aria-label="Typst engine unavailable. Real preview and source mapping are disabled."
        >
          <strong>Typst engine unavailable.</strong>
          <span>Real preview and source mapping are disabled.</span>
        </div>
      ) : null}

      {editorState.mode === 'source' ? (
        <SourcePane
          source={sourcePaneState.source}
          sourceSelection={sourcePaneState.sourceSelection}
          isActive={true}
          onActivate={handleActivateSourceSurface}
          onChange={(source) =>
            setEditorState((currentState) =>
              updateEditorSourceFile(currentState, sourcePaneState.filePath, source)
            )
          }
          onSelectSourceRange={(selection) =>
            handleSourceSelection(sourcePaneState.filePath, sourcePaneState.source, selection)
          }
        />
      ) : editorState.mode === 'split' ? (
        <div className="splitSurface">
          <SourcePane
            source={sourcePaneState.source}
            sourceSelection={sourcePaneState.sourceSelection}
            isActive={editorState.activeEditingSurface === 'source'}
            onActivate={handleActivateSourceSurface}
            onChange={(source) =>
              setEditorState((currentState) =>
                updateEditorSourceFile(currentState, sourcePaneState.filePath, source)
              )
            }
            onSelectSourceRange={(selection) =>
              handleSourceSelection(sourcePaneState.filePath, sourcePaneState.source, selection)
            }
          />
          <PreviewPane
            lines={editorState.preview.lines}
            svgPages={editorState.preview.svgPages}
            selectedRenderedPositions={editorState.selectedRenderedPositions}
            selectedRenderedSelectionBoxes={editorState.selectedRenderedSelectionBoxes}
            sourceLensDraft={sourceLensDraft}
            documentFocusRequest={sourceLensFocusReturnRequest}
            sourceLensError={sourceLensError}
            canCommitSourceLensDraft={canCommitSourceLensDraft}
            canOpenSourceLens={canOpenSourceLens}
            previewKind={editorState.preview.kind}
            compileStatus={editorState.compileStatus}
            compileError={editorState.compileError}
            onPagePoint={
              documentIntelligence && editorState.preview.kind === 'typst'
                ? handlePreviewPagePoint
                : undefined
            }
            onPageDragStart={
              documentIntelligence && editorState.preview.kind === 'typst'
                ? handlePreviewPageDragStart
                : undefined
            }
            onPageDragMove={
              documentIntelligence && editorState.preview.kind === 'typst'
                ? handlePreviewPageDragMove
                : undefined
            }
            onPageDragEnd={
              documentIntelligence && editorState.preview.kind === 'typst'
                ? handlePreviewPageDragEnd
                : undefined
            }
            onPageDoubleClick={
              documentIntelligence && editorState.preview.kind === 'typst'
                ? handlePreviewPageDoubleClick
                : undefined
            }
            onKeyDown={canHandleDocumentKeys ? handleDocumentKeyDown : undefined}
            onCopy={canCopyDocument ? handleDocumentCopy : undefined}
            onCut={canCutDocument ? handleDocumentCut : undefined}
            onPaste={canEditDocument ? handleDocumentPaste : undefined}
            onCompositionStart={canEditDocument ? handleDocumentCompositionStart : undefined}
            onCompositionEnd={canEditDocument ? handleDocumentCompositionEnd : undefined}
            onInput={canEditDocument ? handleDocumentInputBridgeInput : undefined}
            onActivateDocumentSurface={handleActivateDocumentSurface}
            onOpenSourceLens={handleOpenSourceLens}
            onChangeSourceLensDraft={handleChangeSourceLensDraft}
            onCommitSourceLens={handleCommitSourceLens}
            onCancelSourceLens={handleCancelSourceLens}
          />
        </div>
      ) : (
        <PreviewPane
          lines={editorState.preview.lines}
          svgPages={editorState.preview.svgPages}
          selectedRenderedPositions={editorState.selectedRenderedPositions}
          selectedRenderedSelectionBoxes={editorState.selectedRenderedSelectionBoxes}
          sourceLensDraft={sourceLensDraft}
          documentFocusRequest={sourceLensFocusReturnRequest}
          sourceLensError={sourceLensError}
          canCommitSourceLensDraft={canCommitSourceLensDraft}
          canOpenSourceLens={canOpenSourceLens}
          previewKind={editorState.preview.kind}
          compileStatus={editorState.compileStatus}
          compileError={editorState.compileError}
          onPagePoint={
            documentIntelligence && editorState.preview.kind === 'typst'
              ? handlePreviewPagePoint
              : undefined
          }
          onPageDragStart={
            documentIntelligence && editorState.preview.kind === 'typst'
              ? handlePreviewPageDragStart
              : undefined
          }
          onPageDragMove={
            documentIntelligence && editorState.preview.kind === 'typst'
              ? handlePreviewPageDragMove
              : undefined
          }
          onPageDragEnd={
            documentIntelligence && editorState.preview.kind === 'typst'
              ? handlePreviewPageDragEnd
              : undefined
          }
          onPageDoubleClick={
            documentIntelligence && editorState.preview.kind === 'typst'
              ? handlePreviewPageDoubleClick
              : undefined
          }
          onKeyDown={canHandleDocumentKeys ? handleDocumentKeyDown : undefined}
          onCopy={canCopyDocument ? handleDocumentCopy : undefined}
          onCut={canCutDocument ? handleDocumentCut : undefined}
          onPaste={canEditDocument ? handleDocumentPaste : undefined}
          onCompositionStart={canEditDocument ? handleDocumentCompositionStart : undefined}
          onCompositionEnd={canEditDocument ? handleDocumentCompositionEnd : undefined}
          onInput={canEditDocument ? handleDocumentInputBridgeInput : undefined}
          onActivateDocumentSurface={handleActivateDocumentSurface}
          onOpenSourceLens={handleOpenSourceLens}
          onChangeSourceLensDraft={handleChangeSourceLensDraft}
          onCommitSourceLens={handleCommitSourceLens}
          onCancelSourceLens={handleCancelSourceLens}
        />
      )}
    </main>
  )

  function handleDocumentKeyDown(event: KeyboardEvent<HTMLElement>): void {
    if (event.defaultPrevented || isNativeCompositionKeyEvent(event)) {
      return
    }

    if (isUndoShortcut(event)) {
      event.preventDefault()
      setEditorState((currentState) => applyEditorHistoryUndo(currentState))
      return
    }

    if (isRedoShortcut(event)) {
      event.preventDefault()
      setEditorState((currentState) => applyEditorHistoryRedo(currentState))
      return
    }

    if (
      isDocumentInsertLineBelowShortcut(event) &&
      sourceSelection
    ) {
      event.preventDefault()
      setEditorState((currentState) => applyDocumentInsertLineBelow(currentState))
      return
    }

    if (isExpandSelectionShortcut(event)) {
      event.preventDefault()
      handleExpandSelection()
      return
    }

    if (isShrinkSelectionShortcut(event)) {
      event.preventDefault()
      handleShrinkSelection()
      return
    }

    if (isDocumentBoundaryMoveShortcut(event) && sourceSelection) {
      event.preventDefault()
      const direction = createDocumentArrowDirection(event.key)
      if (event.shiftKey) {
        setEditorState((currentState) =>
          applyDocumentSelectionMove(currentState, direction, 'word')
        )
        return
      }

      setEditorState((currentState) =>
        applyDocumentCaretMove(currentState, direction, 'word')
      )
      return
    }

    if (
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      !sourceSelection
    ) {
      return
    }

    if (
      (event.key === '$' || event.key === '#' || event.key === '@' || event.key === '<') &&
      !sourceLensDraft
    ) {
      const triggerDraft =
        event.key === '$'
          ? createInlineMathTriggerSourceLensDraft(editorState)
          : event.key === '#'
            ? createCodeTriggerSourceLensDraft(editorState)
            : event.key === '@'
              ? createReferenceTriggerSourceLensDraft(editorState)
              : createLabelTriggerSourceLensDraft(editorState)
      if (triggerDraft) {
        event.preventDefault()
        setSourceLensDraft(triggerDraft)
        setEditorState((currentState) =>
          applySourceLensPreviewDraft(currentState, {
            range: triggerDraft.range,
            replacement: triggerDraft.value
          })
        )
        return
      }
    }

    if (isDocumentInputBridgeTarget(event) && isPlainDocumentTextKey(event)) {
      return
    }

    if (event.key === 'Backspace') {
      event.preventDefault()
      if (shouldProbeDocumentBackspaceStructureBoundary(editorState)) {
        handleDocumentBackspaceStructureBoundary()
        return
      }
      setEditorState((currentState) => applyDocumentBackspace(currentState))
      return
    }

    if (event.key === 'Delete') {
      event.preventDefault()
      if (shouldProbeDocumentDeleteStructureBoundary(editorState)) {
        handleDocumentDeleteStructureBoundary()
        return
      }
      setEditorState((currentState) => applyDocumentDelete(currentState))
      return
    }

    if (event.key === 'Enter') {
      event.preventDefault()
      if (event.shiftKey) {
        setEditorState((currentState) => applyDocumentTextInput(currentState, '\n'))
        return
      }

      if (
        shouldOpenDocumentSelectionLensOnEnter(editorState) &&
        !sourceLensDraft
      ) {
        if (canOpenSourceLens) {
          handleOpenSourceLens()
        }
        return
      }

      setEditorState((currentState) => applyDocumentTextInput(currentState, '\n'))
      return
    }

    if (isDocumentArrowKey(event.key)) {
      event.preventDefault()
      const direction = createDocumentArrowDirection(event.key)
      const currentEditorState = editorStateRef.current
      if (event.shiftKey) {
        setEditorState((currentState) =>
          applyDocumentSelectionMove(currentState, direction)
        )
        return
      }

      if (shouldProbeDocumentArrowStructureBoundary(currentEditorState, direction)) {
        handleDocumentArrowStructureBoundary(direction, currentEditorState)
        return
      }

      setEditorState((currentState) => applyDocumentCaretMove(currentState, direction))
      return
    }

    if (event.key.length === 1) {
      event.preventDefault()
      setEditorState((currentState) => applyDocumentTextInput(currentState, event.key))
    }
  }

  function handleActivateDocumentSurface(): void {
    setEditorState((currentState) => activateDocumentEditingSurface(currentState))
  }

  function handleActivateSourceSurface(): void {
    setEditorState((currentState) => activateSourceEditingSurface(currentState))
  }

  function handleExpandSelection(): void {
    if (!documentIntelligence || !editorState.selectedSourceRange) {
      return
    }

    const workspace = editorState.workspace
    const selectedRange = editorState.selectedSourceRange

    void documentIntelligence
      .selectionLadderForSourceRange({
        workspace,
        filePath: selectedRange.filePath,
        startOffset: selectedRange.start.offset,
        endOffset: selectedRange.end.offset
      })
      .then((ranges) => {
        setEditorState((currentState) => {
          if (
            currentState.workspace.renderGeneration !== workspace.renderGeneration ||
            currentState.workspace.sourceRevision !== workspace.sourceRevision ||
            !isSameSourceRange(currentState.selectedSourceRange, selectedRange)
          ) {
            return currentState
          }

          const nextRange = pickNextSelectionLadderRange(selectedRange, ranges)
          return nextRange ? applySelectionLadderExpansion(currentState, nextRange) : currentState
        })
      })
      .catch(() => undefined)
  }

  function handleDocumentBackspaceStructureBoundary(): void {
    if (!documentIntelligence || !editorState.selectedSourceRange) {
      setEditorState((currentState) => applyDocumentBackspace(currentState))
      return
    }

    const workspace = createEditorCompileWorkspace(editorState)
    const selectedRange = editorState.selectedSourceRange
    const source = editorState.source
    const probeOffset = Math.max(0, selectedRange.start.offset - 1)

    void documentIntelligence
      .selectionLadderForSourceRange({
        workspace,
        filePath: selectedRange.filePath,
        startOffset: probeOffset,
        endOffset: probeOffset
      })
      .then((ranges) => {
        setEditorState((currentState) => {
          if (
            currentState.workspace.renderGeneration !== workspace.renderGeneration ||
            currentState.workspace.sourceRevision !== workspace.sourceRevision ||
            currentState.source !== source ||
            !isSameSourceRange(currentState.selectedSourceRange, selectedRange)
          ) {
            return currentState
          }

          const structureRange = pickDocumentBackspaceStructureBoundaryRange(
            selectedRange,
            ranges,
            source
          )

          return structureRange
            ? applySelectedSourceRange(currentState, structureRange)
            : applyDocumentBackspace(currentState)
        })
      })
      .catch(() => {
        setEditorState((currentState) =>
          currentState.source === source &&
          isSameSourceRange(currentState.selectedSourceRange, selectedRange)
            ? applyDocumentBackspace(currentState)
            : currentState
        )
      })
  }

  function handleDocumentDeleteStructureBoundary(): void {
    if (!documentIntelligence || !editorState.selectedSourceRange) {
      setEditorState((currentState) => applyDocumentDelete(currentState))
      return
    }

    const workspace = createEditorCompileWorkspace(editorState)
    const selectedRange = editorState.selectedSourceRange
    const source = editorState.source
    const probeOffset =
      source[selectedRange.end.offset] === '#'
        ? Math.min(source.length, selectedRange.end.offset + '#'.length)
        : selectedRange.end.offset

    void documentIntelligence
      .selectionLadderForSourceRange({
        workspace,
        filePath: selectedRange.filePath,
        startOffset: probeOffset,
        endOffset: probeOffset
      })
      .then((ranges) => {
        setEditorState((currentState) => {
          if (
            currentState.workspace.renderGeneration !== workspace.renderGeneration ||
            currentState.workspace.sourceRevision !== workspace.sourceRevision ||
            currentState.source !== source ||
            !isSameSourceRange(currentState.selectedSourceRange, selectedRange)
          ) {
            return currentState
          }

          const structureRange = pickDocumentDeleteStructureBoundaryRange(
            selectedRange,
            ranges,
            source
          )

          return structureRange
            ? applySelectedSourceRange(currentState, structureRange)
            : applyDocumentDelete(currentState)
        })
      })
      .catch(() => {
        setEditorState((currentState) =>
          currentState.source === source &&
          isSameSourceRange(currentState.selectedSourceRange, selectedRange)
            ? applyDocumentDelete(currentState)
            : currentState
        )
      })
  }

  function handleDocumentArrowStructureBoundary(
    direction: DocumentArrowDirection,
    sourceState = editorStateRef.current
  ): void {
    if (!documentIntelligence || !sourceState.selectedSourceRange) {
      setEditorState((currentState) => applyDocumentCaretMove(currentState, direction))
      return
    }

    const workspace = createEditorCompileWorkspace(sourceState)
    const selectedRange = sourceState.selectedSourceRange
    const source = sourceState.source
    const probeOffset = createDocumentArrowStructureBoundaryProbeOffset(
      source,
      selectedRange,
      direction
    )
    if (probeOffset === null) {
      setEditorState((currentState) => applyDocumentCaretMove(currentState, direction))
      return
    }

    void documentIntelligence
      .selectionLadderForSourceRange({
        workspace,
        filePath: selectedRange.filePath,
        startOffset: probeOffset,
        endOffset: probeOffset
      })
      .then((ranges) => {
        setEditorState((currentState) => {
          if (
            currentState.workspace.renderGeneration !== workspace.renderGeneration ||
            currentState.workspace.sourceRevision !== workspace.sourceRevision ||
            currentState.source !== source ||
            !isSameSourceRange(currentState.selectedSourceRange, selectedRange)
          ) {
            return currentState
          }

          const structureRange = pickDocumentArrowStructureBoundaryRange(
            selectedRange,
            ranges,
            source,
            direction
          )

          return structureRange
            ? applySelectedSourceRange(currentState, structureRange)
            : applyDocumentCaretMove(currentState, direction)
        })
      })
      .catch(() => {
        setEditorState((currentState) =>
          currentState.source === source &&
          isSameSourceRange(currentState.selectedSourceRange, selectedRange)
            ? applyDocumentCaretMove(currentState, direction)
            : currentState
        )
      })
  }

  function handleShrinkSelection(): void {
    setEditorState((currentState) => applySelectionLadderShrink(currentState))
  }

  function handleOpenSourceLens(): void {
    if (
      !editorState.selectedSourceRange ||
      !selectedWorkspaceSourceText ||
      editorState.selectedRenderedSelectionBoxes.length === 0
    ) {
      return
    }

    setSourceLensDraft({
      range: editorState.selectedSourceRange,
      value: selectedWorkspaceSourceText,
      originalValue: selectedWorkspaceSourceText,
      anchorBoxes: editorState.selectedRenderedSelectionBoxes.map((box) => ({ ...box })),
      sourceRevision: editorState.workspace.sourceRevision
    })
  }

  function handleChangeSourceLensDraft(value: string): void {
    if (!sourceLensDraft) {
      return
    }

    setSourceLensDraft((currentDraft) =>
      currentDraft ? { ...currentDraft, value } : currentDraft
    )
    setEditorState((currentState) =>
      applySourceLensPreviewDraft(currentState, {
        range: sourceLensDraft.range,
        replacement: value
      })
    )
  }

  function handleCommitSourceLens(): void {
    if (!sourceLensDraft) {
      return
    }

    if (sourceLensDraft.value === sourceLensDraft.originalValue) {
      setEditorState((currentState) => restoreSourceLensAnchorSelection(currentState))
      setSourceLensDraft(null)
      requestSourceLensFocusReturn()
      return
    }

    if (!canCommitSourceLensDraft) {
      return
    }

    setEditorState((currentState) => {
      const draftedState = applySourceLensPreviewDraft(currentState, {
        range: sourceLensDraft.range,
        replacement: sourceLensDraft.value
      })

      return commitSourceLensPreviewDraft(draftedState)
    })
    setSourceLensDraft(null)
    requestSourceLensFocusReturn()
  }

  function handleCancelSourceLens(): void {
    setEditorState((currentState) => restoreSourceLensAnchorSelection(currentState))
    setSourceLensDraft(null)
    requestSourceLensFocusReturn()
  }

  function requestSourceLensFocusReturn(): void {
    setSourceLensFocusReturnRequest((request) => request + 1)
  }

  function restoreSourceLensAnchorSelection(currentState: EditorState): EditorState {
    const cancelledState = cancelSourceLensPreviewDraft(currentState)
    if (!sourceLensDraft || sourceLensDraft.triggerKind) {
      return cancelledState
    }

    const restoredRangeState = applySelectedSourceRange(cancelledState, sourceLensDraft.range)
    return applySelectedRenderedSelectionBoxes(restoredRangeState, sourceLensDraft.anchorBoxes)
  }

  function handleDocumentPaste(event: ReactClipboardEvent<HTMLElement>): void {
    if (!sourceSelection) {
      return
    }

    const text = event.clipboardData.getData('text/plain')
    if (!text) {
      return
    }

    event.preventDefault()
    setEditorState((currentState) => applyDocumentPaste(currentState, text))
  }

  function handleDocumentCopy(event: ReactClipboardEvent<HTMLElement>): void {
    const text = createSelectedSourceText({
      source: editorState.source,
      mainFilePath: editorState.workspace.mainFilePath,
      selectedSourceRange: editorState.selectedSourceRange
    })
    if (!text) {
      return
    }

    event.preventDefault()
    event.clipboardData.setData('text/plain', text)
  }

  function handleDocumentCut(event: ReactClipboardEvent<HTMLElement>): void {
    const text = createSelectedSourceText({
      source: editorState.source,
      mainFilePath: editorState.workspace.mainFilePath,
      selectedSourceRange: editorState.selectedSourceRange
    })
    if (!text) {
      return
    }

    event.preventDefault()
    event.clipboardData.setData('text/plain', text)
    setEditorState((currentState) => applyDocumentCut(currentState))
  }

  function handleDocumentCompositionStart(): void {
    documentCompositionCommitTextRef.current = null
    documentCompositionJustEndedRef.current = false
  }

  function handleDocumentCompositionEnd(
    event: ReactCompositionEvent<HTMLElement>
  ): void {
    const text = extractDocumentCompositionEndText(event)
    documentCompositionJustEndedRef.current = true
    if (!text) {
      documentCompositionCommitTextRef.current = null
      setEditorState((currentState) => applyDocumentCompositionCancel(currentState))
      return
    }

    documentCompositionCommitTextRef.current = text
    setEditorState((currentState) => applyDocumentCompositionCommit(currentState, text))
  }

  function handleDocumentInputBridgeInput(
    event: ReactFormEvent<HTMLTextAreaElement>
  ): void {
    const nativeEvent = event.nativeEvent as InputEvent
    if (nativeEvent.isComposing) {
      const text = extractDocumentInputBridgeText(event)
      setEditorState((currentState) => applyDocumentCompositionPreview(currentState, text))
      return
    }

    const inputType = typeof nativeEvent.inputType === 'string' ? nativeEvent.inputType : ''
    const isCompositionInput =
      documentCompositionJustEndedRef.current ||
      inputType.toLowerCase().includes('composition')
    const text = extractDocumentInputBridgeText(event, {
      preferEventData: isCompositionInput
    })
    event.currentTarget.value = ''
    documentCompositionJustEndedRef.current = false
    if (!text) {
      documentCompositionCommitTextRef.current = null
      if (isCompositionInput) {
        setEditorState((currentState) => applyDocumentCompositionCancel(currentState))
      }
      return
    }

    if (!sourceSelection && !isCompositionInput) {
      documentCompositionCommitTextRef.current = null
      return
    }

    if (isCompositionInput && documentCompositionCommitTextRef.current !== null) {
      documentCompositionCommitTextRef.current = null
      return
    }

    documentCompositionCommitTextRef.current = null
    setEditorState((currentState) =>
      isCompositionInput
        ? applyDocumentCompositionCommit(currentState, text)
        : applyDocumentTextInput(currentState, text)
    )
  }

  function handleSourceSelection(
    filePath: string,
    source: string,
    selection: SourceSelection
  ): void {
    setEditorState((currentState) =>
      applySelectedSourceRange(
        currentState,
        createSourceRangeForSelection({
          source,
          mainFilePath: filePath,
          selection
        })
      )
    )
  }

  function handlePreviewPageDragStart({
    pageIndex,
    pagePoint,
    clientPoint,
    shiftKey
  }: PreviewPagePointerPoint): void {
    documentDragRequestIdRef.current += 1
    documentDragLastAppliedRequestIdRef.current = 0
    documentDragAnchorRef.current = {
      pageIndex,
      pagePoint,
      clientPoint,
      shiftKey,
      renderGeneration: editorState.workspace.renderGeneration,
      sourceRevision: editorState.workspace.sourceRevision
    }
  }

  function handlePreviewPageDragMove(point: PreviewPagePointerPoint): void {
    if (!documentIntelligence) {
      return
    }

    const anchor = documentDragAnchorRef.current
    if (!anchor) {
      return
    }

    const sourceState = editorState
    if (
      sourceState.workspace.renderGeneration !== anchor.renderGeneration ||
      sourceState.workspace.sourceRevision !== anchor.sourceRevision
    ) {
      return
    }

    if (!isDocumentDragPastClickTolerance(anchor, point)) {
      return
    }

    const requestId = ++documentDragRequestIdRef.current
    applyResolvedDocumentDragSelection({
      sourceState,
      anchor,
      point,
      requestId,
      requireActiveDrag: true
    })
  }

  function handlePreviewPageDragEnd(point: PreviewPagePointerPoint): void {
    if (!documentIntelligence) {
      return
    }

    const anchor = documentDragAnchorRef.current
    const requestId = ++documentDragRequestIdRef.current
    documentDragAnchorRef.current = null
    if (!anchor) {
      handlePreviewPagePoint(point)
      return
    }

    const sourceState = editorState
    if (
      sourceState.workspace.renderGeneration !== anchor.renderGeneration ||
      sourceState.workspace.sourceRevision !== anchor.sourceRevision
    ) {
      return
    }

    if (!isDocumentDragPastClickTolerance(anchor, point)) {
      if (point.shiftKey && editorState.selectedSourceRange) {
        handlePreviewPageShiftClick(point)
      } else {
        handlePreviewPagePoint(point)
      }
      return
    }

    applyResolvedDocumentDragSelection({
      sourceState,
      anchor,
      point,
      requestId,
      requireActiveDrag: false
    })
  }

  function applyResolvedDocumentDragSelection({
    sourceState,
    anchor,
    point,
    requestId,
    requireActiveDrag
  }: {
    sourceState: EditorState
    anchor: DocumentDragAnchor
    point: PreviewPagePointerPoint
    requestId: number
    requireActiveDrag: boolean
  }): void {
    void Promise.all([
      resolveSourceRangeForPagePoint(sourceState, anchor),
      resolveSourceRangeForPagePoint(sourceState, point)
    ])
      .then(([anchorRange, focusRange]) => {
        if (!anchorRange || !focusRange) {
          return
        }

        if (
          !canApplyResolvedDocumentDragSelection({
            currentRequestId: documentDragRequestIdRef.current,
            lastAppliedRequestId: documentDragLastAppliedRequestIdRef.current,
            requestId,
            requireActiveDrag,
            hasActiveDrag: Boolean(documentDragAnchorRef.current)
          })
        ) {
          return
        }

        documentDragLastAppliedRequestIdRef.current = requestId
        setEditorState((currentState) => {
          if (
            currentState.workspace.renderGeneration !== sourceState.workspace.renderGeneration ||
            currentState.workspace.sourceRevision !== sourceState.workspace.sourceRevision
          ) {
            return currentState
          }

          const source = currentState.workspace.files[anchorRange.filePath]?.contents
          if (source === undefined) {
            return currentState
          }

          const selectedRange = createSourceRangeBetweenSourceRanges({
            source,
            anchorRange,
            focusRange
          })

          return selectedRange
            ? applyDocumentDragSelection(currentState, {
                selectedSourceRange: selectedRange,
                anchorRange,
                focusRange
              })
            : currentState
        })
      })
      .catch(() => undefined)
  }

  function handlePreviewPageShiftClick(point: PreviewPagePoint): void {
    const sourceState = editorState

    void resolveSourceRangeForPagePoint(sourceState, point)
      .then((focusRange) => {
        if (!focusRange) {
          return
        }

        setEditorState((currentState) => {
          if (
            currentState.workspace.renderGeneration !== sourceState.workspace.renderGeneration ||
            currentState.workspace.sourceRevision !== sourceState.workspace.sourceRevision ||
            !currentState.selectedSourceRange
          ) {
            return currentState
          }

          return applyDocumentShiftClickSelection(currentState, focusRange)
        })
      })
      .catch(() => undefined)
  }

  function handlePreviewPageDoubleClick(point: PreviewPagePoint): void {
    const sourceState = editorState

    void resolveSourceRangeForPagePoint(sourceState, point)
      .then((focusRange) => {
        if (!focusRange) {
          return
        }

        setEditorState((currentState) => {
          if (
            currentState.workspace.renderGeneration !== sourceState.workspace.renderGeneration ||
            currentState.workspace.sourceRevision !== sourceState.workspace.sourceRevision
          ) {
            return currentState
          }

          return applyDocumentDoubleClickSelection(currentState, focusRange)
        })
      })
      .catch(() => undefined)
  }

  function handlePreviewPagePoint(point: PreviewPagePoint): void {
    const sourceState = editorState

    void resolveSourceRangeForPagePoint(sourceState, point)
      .then((range) => {
        setEditorState((currentState) => {
          if (
            currentState.workspace.renderGeneration !== sourceState.workspace.renderGeneration ||
            currentState.workspace.sourceRevision !== sourceState.workspace.sourceRevision
          ) {
            return currentState
          }

          return applySelectedSourceRange(currentState, range)
        })
      })
      .catch(() => undefined)
  }

  function resolveSourceRangeForPagePoint(
    sourceState: EditorState,
    point: PreviewPagePoint
  ): Promise<SourceRange | null> {
    if (!documentIntelligence) {
      return Promise.resolve(null)
    }

    const hit = createRenderedHitForPagePoint(sourceState, {
      pageIndex: point.pageIndex,
      pagePoint: point.pagePoint
    })

    return resolveHitWithProvider({
      provider: {
        resolveSourceRangeForHit(providerHit) {
          return documentIntelligence.resolveSourceRangeForHit({
            workspace: sourceState.workspace,
            hit: providerHit
          })
        }
      },
      hit,
      currentRenderGeneration: sourceState.workspace.renderGeneration,
      currentSourceRevision: sourceState.workspace.sourceRevision
    }).then((resolution) => (resolution.status === 'resolved' ? resolution.range : null))
  }
}

function isSameSourceRange(
  left: EditorState['selectedSourceRange'],
  right: NonNullable<EditorState['selectedSourceRange']>
): boolean {
  return (
    left?.filePath === right.filePath &&
    left.start.offset === right.start.offset &&
    left.end.offset === right.end.offset
  )
}

function extractDocumentInputBridgeText(
  event: ReactCompositionEvent<HTMLElement> | ReactFormEvent<HTMLTextAreaElement>,
  { preferEventData = false }: { preferEventData?: boolean } = {}
): string {
  const nativeEvent = event.nativeEvent as InputEvent | CompositionEvent
  const eventData = typeof nativeEvent.data === 'string' ? nativeEvent.data : ''
  const currentValue =
    event.currentTarget instanceof HTMLTextAreaElement ? event.currentTarget.value : ''

  if (preferEventData && eventData) {
    return eventData
  }

  return currentValue || eventData
}

function extractDocumentCompositionEndText(event: ReactCompositionEvent<HTMLElement>): string {
  const nativeEvent = event.nativeEvent as CompositionEvent
  return typeof nativeEvent.data === 'string' ? nativeEvent.data : ''
}

function isNativeCompositionKeyEvent(event: KeyboardEvent<HTMLElement>): boolean {
  const nativeEvent = event.nativeEvent as globalThis.KeyboardEvent
  return event.nativeEvent.isComposing || nativeEvent.keyCode === 229
}

function isDocumentInputBridgeTarget(event: KeyboardEvent<HTMLElement>): boolean {
  return (
    event.target instanceof HTMLTextAreaElement &&
    event.target.classList.contains('documentInputBridge')
  )
}

function isPlainDocumentTextKey(event: KeyboardEvent<HTMLElement>): boolean {
  return (
    event.key.length === 1 &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey
  )
}

function isDocumentDragPastClickTolerance(
  anchor: PreviewPagePointerPoint,
  point: PreviewPagePointerPoint
): boolean {
  return (
    Math.hypot(
      point.clientPoint.x - anchor.clientPoint.x,
      point.clientPoint.y - anchor.clientPoint.y
    ) > DOCUMENT_DRAG_CLICK_TOLERANCE_PX
  )
}

function isUndoShortcut(event: KeyboardEvent<HTMLElement>): boolean {
  return isPrimaryModifier(event) && !event.shiftKey && event.key.toLowerCase() === 'z'
}

function isRedoShortcut(event: KeyboardEvent<HTMLElement>): boolean {
  const key = event.key.toLowerCase()
  return (
    (isPrimaryModifier(event) && event.shiftKey && key === 'z') ||
    (event.ctrlKey && !event.metaKey && !event.shiftKey && key === 'y')
  )
}

function isExpandSelectionShortcut(event: KeyboardEvent<HTMLElement>): boolean {
  return event.shiftKey && isPrimaryModifier(event) && event.key === 'ArrowUp'
}

function isShrinkSelectionShortcut(event: KeyboardEvent<HTMLElement>): boolean {
  return event.shiftKey && isPrimaryModifier(event) && event.key === 'ArrowDown'
}

function isDocumentBoundaryMoveShortcut(
  event: KeyboardEvent<HTMLElement>
): event is KeyboardEvent<HTMLElement> & { key: 'ArrowLeft' | 'ArrowRight' } {
  return (
    isPrimaryModifier(event) &&
    (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
  )
}

function isDocumentInsertLineBelowShortcut(event: KeyboardEvent<HTMLElement>): boolean {
  return (
    event.metaKey &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    event.key === 'Enter'
  )
}

function isDocumentArrowKey(
  key: string
): key is 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown' {
  return key === 'ArrowLeft' || key === 'ArrowRight' || key === 'ArrowUp' || key === 'ArrowDown'
}

function createDocumentArrowDirection(
  key: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown'
): DocumentArrowDirection {
  return key === 'ArrowLeft'
    ? 'left'
    : key === 'ArrowRight'
      ? 'right'
      : key === 'ArrowUp'
        ? 'up'
        : 'down'
}

function isPrimaryModifier(event: KeyboardEvent<HTMLElement>): boolean {
  return !event.altKey && (event.metaKey || event.ctrlKey)
}

function pickNextSelectionLadderRange(
  currentRange: SourceRange,
  ranges: SourceRange[]
): SourceRange | null {
  return ranges.find((range) => isStrictlyLargerSourceRange(range, currentRange)) ?? null
}

function isStrictlyLargerSourceRange(candidate: SourceRange, current: SourceRange): boolean {
  if (candidate.filePath !== current.filePath) {
    return false
  }

  const candidateStart = Math.min(candidate.start.offset, candidate.end.offset)
  const candidateEnd = Math.max(candidate.start.offset, candidate.end.offset)
  const currentStart = Math.min(current.start.offset, current.end.offset)
  const currentEnd = Math.max(current.start.offset, current.end.offset)

  return (
    candidateStart <= currentStart &&
    currentEnd <= candidateEnd &&
    (candidateStart < currentStart || currentEnd < candidateEnd)
  )
}

function SourcePane({
  source,
  sourceSelection,
  isActive,
  onActivate,
  onChange,
  onSelectSourceRange
}: {
  source: string
  sourceSelection: SourceSelection | null
  isActive: boolean
  onActivate: () => void
  onChange: (nextSource: string) => void
  onSelectSourceRange: (selection: SourceSelection) => void
}): JSX.Element {
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const [sourcePaneScroll, setSourcePaneScroll] = useState({ scrollLeft: 0, scrollTop: 0 })

  function emitSourceSelection(textarea: HTMLTextAreaElement): void {
    onSelectSourceRange({
      start: textarea.selectionStart,
      end: textarea.selectionEnd
    })
  }

  function emitSourceSelectionAfterNativeUpdate(textarea: HTMLTextAreaElement): void {
    window.requestAnimationFrame(() => emitSourceSelection(textarea))
  }

  function updateSourcePaneScroll(textarea: HTMLTextAreaElement): void {
    setSourcePaneScroll((currentScroll) => {
      if (
        currentScroll.scrollLeft === textarea.scrollLeft &&
        currentScroll.scrollTop === textarea.scrollTop
      ) {
        return currentScroll
      }

      return {
        scrollLeft: textarea.scrollLeft,
        scrollTop: textarea.scrollTop
      }
    })
  }

  useEffect(() => {
    if (!sourceSelection) {
      return
    }

    const textarea = textareaRef.current
    if (!textarea) {
      return
    }

    if (isActive) {
      textarea.focus()
    }
    textarea.setSelectionRange(sourceSelection.start, sourceSelection.end)
    textarea.scrollTop = createSourcePaneSelectionScrollTop({
      source,
      selection: sourceSelection,
      ...createSourcePaneScrollMetrics(textarea)
    })
    updateSourcePaneScroll(textarea)
  }, [isActive, source, sourceSelection?.start, sourceSelection?.end])

  return (
    <div className="sourcePaneShell" data-active={isActive ? 'true' : 'false'}>
      <div className="sourcePaneMirrorViewport" aria-hidden="true">
        <pre
          className="sourcePaneMirror"
          style={{
            transform: `translate(${-sourcePaneScroll.scrollLeft}px, ${-sourcePaneScroll.scrollTop}px)`
          }}
        >
          {renderSourcePaneMirrorContent({ source, sourceSelection })}
        </pre>
      </div>
      <textarea
        className="sourcePane"
        ref={textareaRef}
        spellCheck={false}
        value={source}
        onFocus={onActivate}
        onPointerDown={onActivate}
        onPointerMove={(event) => {
          if ((event.buttons & 1) !== 1) {
            return
          }

          onActivate()
          emitSourceSelectionAfterNativeUpdate(event.currentTarget)
        }}
        onScroll={(event) => updateSourcePaneScroll(event.currentTarget)}
        onChange={(event) => {
          onActivate()
          onChange(event.currentTarget.value)
        }}
        onKeyDown={(event) => {
          onActivate()
          emitSourceSelectionAfterNativeUpdate(event.currentTarget)
        }}
        onKeyUp={(event) => {
          onActivate()
          emitSourceSelection(event.currentTarget)
        }}
        onMouseUp={(event) => {
          onActivate()
          emitSourceSelection(event.currentTarget)
        }}
        onSelect={(event) => emitSourceSelection(event.currentTarget)}
      />
    </div>
  )
}

function renderSourcePaneMirrorContent({
  source,
  sourceSelection
}: {
  source: string
  sourceSelection: SourceSelection | null
}): JSX.Element | string {
  if (!sourceSelection) {
    return source
  }

  const start = Math.max(0, Math.min(sourceSelection.start, source.length))
  const end = Math.max(start, Math.min(sourceSelection.end, source.length))
  if (start === end) {
    return (
      <>
        {source.slice(0, start)}
        <span className="sourcePaneMirrorCaret" aria-hidden="true" />
        {source.slice(start)}
      </>
    )
  }

  return (
    <>
      {source.slice(0, start)}
      <mark>{source.slice(start, end)}</mark>
      {source.slice(end)}
    </>
  )
}

function createSourcePaneScrollMetrics(textarea: HTMLTextAreaElement): {
  currentScrollTop: number
  clientHeight: number
  lineHeight: number
  paddingTop: number
  paddingBottom: number
} {
  const styles = window.getComputedStyle(textarea)
  const fontSize = parseCssPixels(styles.fontSize, 14)
  const lineHeight = parseCssPixels(styles.lineHeight, fontSize * 1.62)

  return {
    currentScrollTop: textarea.scrollTop,
    clientHeight: textarea.clientHeight,
    lineHeight,
    paddingTop: parseCssPixels(styles.paddingTop, 0),
    paddingBottom: parseCssPixels(styles.paddingBottom, 0)
  }
}

function parseCssPixels(value: string, fallback: number): number {
  const parsed = Number.parseFloat(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function createDocumentInputBridgeStyle({
  selectedRenderedPositions,
  pageIndex,
  pageSize
}: {
  selectedRenderedPositions: EditorState['selectedRenderedPositions']
  pageIndex: number
  pageSize: { width: number; height: number }
}): ReactCSSProperties | undefined {
  const selectedRenderedPosition = selectedRenderedPositions[0]
  if (!selectedRenderedPosition || selectedRenderedPosition.pageIndex !== pageIndex) {
    return undefined
  }

  const overlayBox = createPageOverlayCaretBox({
    position: selectedRenderedPosition,
    pageSize
  })

  return {
    height: `${overlayBox.heightPercent}%`,
    left: `${overlayBox.leftPercent}%`,
    top: `${overlayBox.topPercent}%`
  }
}

function createDocumentInputBridgePlacement({
  selectedRenderedPositions,
  svgPages
}: {
  selectedRenderedPositions: EditorState['selectedRenderedPositions']
  svgPages: EditorState['preview']['svgPages']
}): { pageIndex: number; style: ReactCSSProperties } | null {
  const selectedRenderedPosition = selectedRenderedPositions[0]
  if (!selectedRenderedPosition) {
    return null
  }

  const page = svgPages.find(
    (candidate) => candidate.pageIndex === selectedRenderedPosition.pageIndex
  )
  if (!page) {
    return null
  }

  const style = createDocumentInputBridgeStyle({
    selectedRenderedPositions,
    pageIndex: selectedRenderedPosition.pageIndex,
    pageSize: page.pageSize
  })

  return style ? { pageIndex: selectedRenderedPosition.pageIndex, style } : null
}

function PreviewPane({
  lines,
  svgPages,
  selectedRenderedPositions,
  selectedRenderedSelectionBoxes,
  sourceLensDraft,
  documentFocusRequest = 0,
  sourceLensError,
  canCommitSourceLensDraft,
  canOpenSourceLens,
  previewKind,
  compileStatus,
  compileError,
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
  onCompositionEnd,
  onInput,
  onActivateDocumentSurface,
  onOpenSourceLens,
  onChangeSourceLensDraft,
  onCommitSourceLens,
  onCancelSourceLens
}: {
  lines: string[]
  svgPages: EditorState['preview']['svgPages']
  selectedRenderedPositions: EditorState['selectedRenderedPositions']
  selectedRenderedSelectionBoxes: EditorState['selectedRenderedSelectionBoxes']
  sourceLensDraft: SourceLensDraft | null
  documentFocusRequest?: number
  sourceLensError: string | null
  canCommitSourceLensDraft: boolean
  canOpenSourceLens: boolean
  previewKind: EditorState['preview']['kind']
  compileStatus: EditorState['compileStatus']
  compileError: string | null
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
  onCompositionEnd?: (event: ReactCompositionEvent<HTMLElement>) => void
  onInput?: (event: ReactFormEvent<HTMLTextAreaElement>) => void
  onActivateDocumentSurface?: () => void
  onOpenSourceLens?: () => void
  onChangeSourceLensDraft?: (value: string) => void
  onCommitSourceLens?: () => void
  onCancelSourceLens?: () => void
}): JSX.Element {
  const inputBridgeRef = useRef<HTMLTextAreaElement>(null)
  const lastInputBridgePlacementRef = useRef<{
    pageIndex: number
    style: ReactCSSProperties
  } | null>(null)
  const [isInputBridgeComposing, setIsInputBridgeComposing] = useState(false)
  const hasDocumentInputBridge = Boolean(
    onKeyDown || onPaste || onCompositionStart || onCompositionEnd || onInput
  )
  const inputBridgePlacement = createDocumentInputBridgePlacement({
    selectedRenderedPositions,
    svgPages
  })
  if (inputBridgePlacement) {
    lastInputBridgePlacementRef.current = inputBridgePlacement
  }
  const inputBridgePageIndex =
    inputBridgePlacement?.pageIndex ??
    lastInputBridgePlacementRef.current?.pageIndex ??
    svgPages[0]?.pageIndex

  useEffect(() => {
    if (!hasDocumentInputBridge) {
      return
    }

    const inputBridge = inputBridgeRef.current
    if (!inputBridge) {
      return
    }

    const activeElement = document.activeElement
    if (documentFocusRequest > 0) {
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
    documentFocusRequest,
    selectedRenderedPositions[0]?.x,
    selectedRenderedPositions[0]?.y,
    selectedRenderedPositions[0]?.height
  ])

  return (
    <section
      className="documentSurface"
      aria-label="Document preview"
      data-testid="document-preview"
      data-preview-kind={previewKind}
      onKeyDown={onKeyDown}
      onCopy={onCopy}
      onCut={onCut}
      onPaste={onPaste}
      onCompositionStart={onCompositionStart}
      onCompositionEnd={onCompositionEnd}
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
      {previewKind === 'typst' ? (
        svgPages.map((page) => {
            const overlaySelectionBoxes =
              sourceLensDraft?.anchorBoxes ?? selectedRenderedSelectionBoxes
            const pageSelectionBoxes = overlaySelectionBoxes.filter(
              (box) => box.pageIndex === page.pageIndex
            )
            const sourceLensAnchorBox =
              overlaySelectionBoxes[0]?.pageIndex === page.pageIndex
                ? overlaySelectionBoxes[0]
                : null
            const documentInputBridgeStyle = createDocumentInputBridgeStyle({
              selectedRenderedPositions,
              pageIndex: page.pageIndex,
              pageSize: page.pageSize
            }) ?? (lastInputBridgePlacementRef.current?.pageIndex === page.pageIndex
              ? lastInputBridgePlacementRef.current.style
              : undefined)
            const shouldRenderDocumentInputBridge =
              hasDocumentInputBridge && page.pageIndex === inputBridgePageIndex

            return (
              <article
                className="typstPage"
                data-page-index={page.pageIndex}
                key={page.pageIndex}
                onPointerDown={(event) => {
                  if (event.button !== 0 || (!onPagePoint && !onPageDragStart)) {
                    return
                  }

                  event.currentTarget.setPointerCapture(event.pointerId)
                  const rect = event.currentTarget.getBoundingClientRect()
                  const pagePoint = createPagePointFromClientPoint({
                    clientPoint: { x: event.clientX, y: event.clientY },
                    pageRect: rect,
                    pageSize: page.pageSize
                  })

                  if (!onPageDragStart) {
                    onPagePoint?.({
                      pageIndex: page.pageIndex,
                      pagePoint
                    })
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
                  if ((event.buttons & 1) !== 1 || !onPageDragMove) {
                    return
                  }

                  const rect = event.currentTarget.getBoundingClientRect()
                  const pagePoint = createPagePointFromClientPoint({
                    clientPoint: { x: event.clientX, y: event.clientY },
                    pageRect: rect,
                    pageSize: page.pageSize
                  })

                  onPageDragMove({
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

                  const rect = event.currentTarget.getBoundingClientRect()
                  const pagePoint = createPagePointFromClientPoint({
                    clientPoint: { x: event.clientX, y: event.clientY },
                    pageRect: rect,
                    pageSize: page.pageSize
                  })

                  if (!onPageDragEnd) {
                    onPagePoint?.({
                      pageIndex: page.pageIndex,
                      pagePoint
                    })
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

                  const rect = event.currentTarget.getBoundingClientRect()
                  const pagePoint = createPagePointFromClientPoint({
                    clientPoint: { x: event.clientX, y: event.clientY },
                    pageRect: rect,
                    pageSize: page.pageSize
                  })

                  onPageDoubleClick({
                    pageIndex: page.pageIndex,
                    pagePoint
                  })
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
                      onPaste?.(event)
                    }}
                    onCompositionStart={(event) => {
                      event.stopPropagation()
                      event.currentTarget.value = ''
                      setIsInputBridgeComposing(true)
                      onCompositionStart?.(event)
                    }}
                    onCompositionEnd={(event) => {
                      event.stopPropagation()
                      setIsInputBridgeComposing(false)
                      onCompositionEnd?.(event)
                    }}
                    onInput={(event) => {
                      event.stopPropagation()
                      onInput?.(event)
                      if (!onInput && !(event.nativeEvent as InputEvent).isComposing) {
                        event.currentTarget.value = ''
                      }
                    }}
                  />
                ) : null}
                <div className="typstPageSvg" dangerouslySetInnerHTML={{ __html: page.svg }} />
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
                {canOpenSourceLens &&
                !sourceLensDraft &&
                sourceLensAnchorBox &&
                onOpenSourceLens ? (
                  <SourceLensButton
                    anchorBox={sourceLensAnchorBox}
                    pageSize={page.pageSize}
                    onOpenSourceLens={onOpenSourceLens}
                  />
                ) : null}
                {sourceLensDraft &&
                sourceLensAnchorBox &&
                onChangeSourceLensDraft &&
                onCommitSourceLens &&
                onCancelSourceLens ? (
                  <SourceLensEditor
                    anchorBox={sourceLensAnchorBox}
                    pageSize={page.pageSize}
                    value={sourceLensDraft.value}
                    initialSelection={sourceLensDraft.initialSelection}
                    commitOnEnter={sourceLensDraft.commitOnEnter}
                    compileError={sourceLensError}
                    canCommit={canCommitSourceLensDraft}
                    onChange={onChangeSourceLensDraft}
                    onCommit={onCommitSourceLens}
                    onCancel={onCancelSourceLens}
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
      ) : previewKind === 'loading' ? (
        compileStatus === 'first-render-failed' ? (
          <article
            className="previewFirstRenderError"
            data-testid="preview-first-render-error"
            role="status"
          >
            <strong>Preview failed</strong>
            <span>{compileError ?? 'Typst could not render this document.'}</span>
          </article>
        ) : (
          <article className="previewLoading" data-testid="preview-loading" role="status">
            <div className="previewProgress" role="progressbar" aria-label="Loading Typst preview">
              <span />
            </div>
            <strong>Loading Typst preview</strong>
          </article>
        )
      ) : (
        <article className="page">
          {lines.map((line, index) => {
            if (line.startsWith('=')) {
              const depth = line.match(/^=+/)?.[0].length ?? 1
              const text = line.replace(/^=+\s*/, '')
              const Heading = depth > 1 ? 'h2' : 'h1'
              return <Heading key={`${index}-${line}`}>{text}</Heading>
            }

            if (line.startsWith('- ')) {
              return <p key={`${index}-${line}`}>• {line.slice(2)}</p>
            }

            return <p key={`${index}-${line}`}>{line}</p>
          })}
        </article>
      )}
    </section>
  )
}

function isInteractiveDocumentControl(target: EventTarget): boolean {
  return (
    target instanceof Element &&
    Boolean(target.closest('button, input, textarea, select, [contenteditable="true"]'))
  )
}
