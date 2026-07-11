import { useCallback, useEffect, useRef, useState } from 'react'
import type { JSX, KeyboardEvent } from 'react'

import {
  TYLINA_RENDERED_EVENT,
  activateDocumentEditingSurface,
  activateSourceEditingSurface,
  applyDocumentInsertLineBelow,
  applyDocumentCaretMappingResult,
  applyDocumentSelectionMove,
  applyDocumentTextInput,
  applyEditorHistoryRedo,
  applyEditorHistoryUndo,
  applySelectedRenderedSelectionBoxes,
  applySelectionLadderExpansion,
  applySelectionLadderShrink,
  applySourceEditorSelection,
  canResolveSelectedRenderedCaret,
  canResolveSelectedRenderedSelection,
  createDocumentWhitespaceHint,
  createEditorCompileRequestKey,
  createEditorCompileWorkspace,
  createInitialEditorState,
  createInitialLoadingEditorState,
  createRenderedEventDetail,
  createSelectedSourceText,
  createSelectedWorkspaceSourceText,
  createSourcePaneState,
  createSourceRangeForSelection,
  createSourceSelectionForRange,
  emitRenderedEvent,
  setEditorMode,
  shouldOpenDocumentSelectionLensOnEnter,
  shouldRenderDocumentSourceSelectionRange,
  updateEditorSourceFile,
  type DocumentArrowDirection,
  type EditorState,
  type Mode,
  type SourceSelection
} from './editor/state'
import { resolveDocumentCollapsedSourceFeedback } from './document/feedback-resolution'
import { useDocumentInputHandlers } from './document/use-document-input-handlers'
import { useDocumentPageInteractions } from './document/page-interactions'
import { useDocumentTargetResolution } from './document/use-document-target-resolution'
import { createSourceLensDraftSessionKey } from './source-lens/model'
import {
  useSourceLensController,
  type SourceLensExitTargetResolver
} from './source-lens/use-source-lens-controller'
import { SplitSurface } from './split/surface-ui'
import { useSourceEditorLanguageServiceSession } from './source-editor/language-service/use-session'
import {
  isPendingAnchoredSourceLensTriggerKey,
  isSameSourceRange,
  pickNextSelectionLadderRange
} from './source-lens/app-bridge'
import { SourcePane } from './source-editor/pane-ui'
import { TemplateGalleryModal } from './templates/gallery/ui'
import { ExportToolModal } from './export/tool-ui'
import { useExportController } from './export/use-export-controller'
import { QuickExportNotice } from './export/quick-notice'
import { SymbolPalettePopover } from './symbols/ui'
import { useSymbolPaletteController } from './symbols/use-symbol-palette-controller'
import { WorkspaceSidebar } from './workspace/sidebar-ui'
import { createWorkspaceSidebarModel } from './workspace/ui-model'
import { createActiveWorkspaceTitle } from './workspace/current-entry'
import { useWorkspaceSession } from './workspace/use-workspace-session'
import {
  WorkspaceNoMainDocumentSurface,
  type ActiveWhitespaceHintDisplay
} from './document/preview-pane'
import { DocumentPane } from './document/document-pane'
import { useEditorCompileQueue } from './compile/use-compile-queue'
import {
  createDocumentPrimaryArrowGranularity,
  createDocumentArrowDirection,
  isDocumentArrowKey,
  isDocumentInsertLineBelowShortcut,
  isDocumentPrimaryArrowShortcut,
  isDocumentWordBackspaceShortcut,
  isExpandSelectionShortcut,
  isNativeCompositionKeyEvent,
  isRedoShortcut,
  isShrinkSelectionShortcut,
  isSourceLensKeyboardEventTarget,
  isUndoShortcut
} from './document/keyboard-shortcuts'
import {
  AppTitlebar,
  createWindowDocumentTitle,
  useAppTitlebarChrome
} from './app/chrome'
import {
  createInitialWhitespaceHintDisplayState,
  createInitialWorkspaceSidebarCollapsedState,
  persistWhitespaceHintDisplayState,
  persistWorkspaceSidebarCollapsedState
} from './app/preferences'

export function App(): JSX.Element {
  const documentIntelligence = window.tylina?.documentIntelligence
  const sourceEditorLanguageService = window.tylina?.sourceEditorLanguageService
  const editorSettings = window.tylina?.editorSettings
  const workspacePersistence = window.tylina?.workspacePersistence
  const templateGallery = window.tylina?.templateGallery
  const exportApi = window.tylina?.export
  const symbolPalette = window.tylina?.symbolPalette
  const [editorState, setEditorState] = useState<EditorState>(() =>
    documentIntelligence ? createInitialLoadingEditorState() : createInitialEditorState()
  )
  const editorStateRef = useRef(editorState)
  editorStateRef.current = editorState
  const resolveDocumentTargetMoveFromStateRef =
    useRef<SourceLensExitTargetResolver | null>(null)
  const [isWorkspaceSidebarCollapsed, setIsWorkspaceSidebarCollapsed] = useState(
    createInitialWorkspaceSidebarCollapsedState
  )
  const [whitespaceHintDisplay, setWhitespaceHintDisplay] = useState(
    createInitialWhitespaceHintDisplayState
  )
  const {
    isTitlebarChromeRevealed,
    handleAppPointerMove,
    handleAppPointerLeave
  } = useAppTitlebarChrome()
  const [isTemplateGalleryOpen, setIsTemplateGalleryOpen] = useState(false)
  const [templateGalleryInitialSelectedSpec, setTemplateGalleryInitialSelectedSpec] =
    useState<string | null>(null)
  const {
    workspaceRecentEntries,
    browsingWorkspaceRecord,
    hasLoadedWorkspaceSession,
    applyPersistedWorkspaceOpenResult,
    handleRequestOpenItem,
    handleCreateDraftWorkspace,
    handleOpenRecentEntry,
    handleDeleteRecentEntry,
    handleRenameRecentEntry,
    handleSwitchWorkspaceMainFile,
    handleOpenWorkspaceSourceFile,
    handleCreateWorkspaceEntry,
    handleRenameWorkspaceEntry,
    handleDeleteWorkspaceEntry,
    handleRevealWorkspacePath,
    handleShowWorkspacePathInfo,
    handleOpenWorkspacePath,
    handleCopyWorkspaceText
  } = useWorkspaceSession({
    workspacePersistence,
    editorState,
    editorStateRef,
    setEditorState,
    isWorkspaceSidebarCollapsed,
    onLoadSidebarCollapsed(sidebarCollapsed) {
      setIsWorkspaceSidebarCollapsed(sidebarCollapsed)
      persistWorkspaceSidebarCollapsedState(sidebarCollapsed)
    },
    hasDocumentIntelligence: Boolean(documentIntelligence)
  })
  const isBrowsingWorkspaceWithoutMain = browsingWorkspaceRecord?.mainFilePath === null
  const isProviderUnavailable = !documentIntelligence
  const sourceSelection = createSourceSelectionForRange({
    source: editorState.source,
    mainFilePath: editorState.workspace.mainFilePath,
    selectedSourceRange: editorState.selectedSourceRange
  })
  const isDocumentEditingSurfaceActive =
    editorState.mode === 'document' ||
    (editorState.mode === 'split' && editorState.activeEditingSurface === 'document')
  const canUseDocumentIntelligence =
    Boolean(documentIntelligence) && editorState.preview.kind === 'typst'
  const canHandleDocumentKeys =
    isDocumentEditingSurfaceActive &&
    canUseDocumentIntelligence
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
  const {
    sourceLensDraft,
    sourceLensDraftRef,
    sourceLensFocusReturnRequest,
    pendingAnchoredSourceLensTriggerRef,
    sourceLensLanguageContext,
    canCommitSourceLensDraft,
    openSourceLensDraft,
    openPendingAnchoredSourceLensTrigger,
    openLabelTriggerSourceLens,
    openDocumentTargetSourceLensDraft,
    handleOpenSourceLens,
    handleChangeSourceLensDraft,
    handleCommitSourceLens,
    handleCancelSourceLens,
    requestSourceLensFinish,
    handleDocumentFeedbackTarget
  } = useSourceLensController({
    editorState,
    editorStateRef,
    setEditorState,
    isDocumentEditingSurfaceActive,
    selectedWorkspaceSourceText,
    resolveDocumentTargetMoveFromStateRef
  })
  const {
    handleDocumentPaste,
    handleDocumentCopy,
    handleDocumentCut,
    handleDocumentCompositionStart,
    handleDocumentCompositionEnd,
    handleDocumentInputBridgeInput
  } = useDocumentInputHandlers({
    editorState,
    setEditorState,
    sourceSelection,
    pendingAnchoredSourceLensTriggerRef
  })
  const activeWhitespaceHintDisplay: ActiveWhitespaceHintDisplay | null =
    whitespaceHintDisplay === 'off' ? null : whitespaceHintDisplay
  const documentWhitespaceHint = activeWhitespaceHintDisplay
    ? createDocumentWhitespaceHint(editorState)
    : null
  const sourcePaneState = createSourcePaneState(editorState)
  const {
    diagnosticMarkers: sourceEditorDiagnosticMarkers,
    session: sourceEditorLanguageServiceSession,
    syncedDocument: syncedSourceEditorDocument
  } = useSourceEditorLanguageServiceSession({
    api: sourceEditorLanguageService,
    editorState,
    sourceLensLanguageContext,
    sourcePaneState,
    isBrowsingWorkspaceWithoutMain
  })
  const isSourceLensLanguageServiceDocumentSynced = Boolean(
    sourceLensLanguageContext &&
      syncedSourceEditorDocument?.uri === sourceLensLanguageContext.document.uri &&
      syncedSourceEditorDocument.version === sourceLensLanguageContext.document.version
  )
  const symbolPaletteController = useSymbolPaletteController({
    api: symbolPalette,
    hasActiveSourceLens: Boolean(sourceLensDraft),
    languageServiceSession: sourceEditorLanguageServiceSession,
    editorStateRef,
    setEditorState
  })
  const exportController = useExportController({
    api: exportApi,
    session: sourceEditorLanguageServiceSession,
    workspace: editorState.workspace,
    canExport: !isBrowsingWorkspaceWithoutMain && editorState.preview.kind === 'typst'
  })
  const workspaceSidebarModel = createWorkspaceSidebarModel({
    workspaces: [editorState.workspace],
    browsingWorkspace: browsingWorkspaceRecord,
    activeWorkspaceRootPath: browsingWorkspaceRecord?.rootPath ?? editorState.workspace.rootPath,
    activeFilePath: browsingWorkspaceRecord
      ? browsingWorkspaceRecord.activeSourceFilePath ?? undefined
      : sourcePaneState.filePath,
    recentEntries: workspaceRecentEntries,
    isCollapsed: isWorkspaceSidebarCollapsed,
    locale: navigator.language
  })
  const shouldShowSplitSurface = editorState.mode === 'split' || editorState.mode === 'source'
  const activeWorkspaceTitle = createActiveWorkspaceTitle({
    recentEntries: workspaceRecentEntries,
    identity: {
      rootPath: browsingWorkspaceRecord?.rootPath ?? editorState.workspace.rootPath,
      mainFilePath: browsingWorkspaceRecord?.mainFilePath ?? editorState.workspace.mainFilePath
    },
    locale: navigator.language
  })
  const canCopyDocument = isDocumentEditingSurfaceActive && Boolean(selectedSourceText)
  const canCutDocument = canEditDocument && Boolean(selectedSourceText)
  const canOpenSourceLens =
    isDocumentEditingSurfaceActive &&
    Boolean(
      documentIntelligence &&
        selectedWorkspaceSourceText &&
        editorState.selectedRenderedSelectionBoxes.length > 0
    )
  const shouldShowCompileNotice =
    !isBrowsingWorkspaceWithoutMain &&
    editorState.compileStatus === 'failed' &&
    editorState.compileError
  const {
    incrementalSvgRenderJob,
    handleIncrementalSvgRenderResult,
    handleIncrementalSvgRenderError,
    handleIncrementalSvgRendererReset
  } = useEditorCompileQueue({
    documentIntelligence,
    editorState,
    editorStateRef,
    setEditorState,
    hasLoadedWorkspaceSession,
    isBrowsingWorkspaceWithoutMain
  })
  const {
    handlePreviewPageDragStart,
    handlePreviewPageDragMove,
    handlePreviewPageDragEnd,
    handlePreviewPageDoubleClick,
    handlePreviewPagePoint
  } = useDocumentPageInteractions({
    documentIntelligence,
    editorState,
    setEditorState,
    sourceLensDraftRef
  })
  const {
    resolveDocumentTargetMove,
    resolveDocumentTargetMoveFromState,
    resolveDocumentDeletion,
    resolveLabelAttachTrigger
  } = useDocumentTargetResolution({
    documentIntelligence,
    editorStateRef,
    setEditorState,
    openSourceLensDraft
  })
  resolveDocumentTargetMoveFromStateRef.current = resolveDocumentTargetMoveFromState

  useEffect(() => {
    document.title = createWindowDocumentTitle(activeWorkspaceTitle)
  }, [activeWorkspaceTitle])

  useEffect(() => {
    if (!templateGallery) {
      return
    }

    return templateGallery.onShowBrowser((payload) => {
      setTemplateGalleryInitialSelectedSpec(payload?.spec ?? null)
      setIsTemplateGalleryOpen(true)
    })
  }, [templateGallery])

  useEffect(() => {
    emitRenderedEvent(window, createRenderedEventDetail(editorState))
  }, [editorState])

  useEffect(() => {
    if (!editorSettings) {
      return
    }

    void editorSettings
      .updateWhitespaceHintDisplay(whitespaceHintDisplay)
      .catch((error) => console.error('Whitespace hint setting sync failed', error))
  }, [editorSettings, whitespaceHintDisplay])

  useEffect(() => {
    if (!editorSettings) {
      return
    }

    return editorSettings.onWhitespaceHintDisplayChange((display) => {
      setWhitespaceHintDisplay(display)
      persistWhitespaceHintDisplayState(display)
    })
  }, [editorSettings])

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
      : resolveDocumentCollapsedSourceFeedback({
          documentIntelligence,
          workspace,
          filePath: selectedRange.filePath,
          offset: selectedRange.start.offset
        })

    void renderedMappingPromise
      .then((result) => {
        if (cancelled) {
          return
        }

        const currentStateBeforeMapping = editorStateRef.current
        const canApplyMappingToCurrentState =
          createEditorCompileRequestKey(currentStateBeforeMapping) === mappingRequestKey &&
          createEditorCompileWorkspace(currentStateBeforeMapping).renderGeneration ===
            workspace.renderGeneration &&
          createEditorCompileWorkspace(currentStateBeforeMapping).sourceRevision ===
            workspace.sourceRevision &&
          currentStateBeforeMapping.compileStatus === 'success' &&
          currentStateBeforeMapping.preview.kind === 'typst' &&
          isSameSourceRange(currentStateBeforeMapping.selectedSourceRange, selectedRange)

        if (canApplyMappingToCurrentState && result.kind === 'target') {
          handleDocumentFeedbackTarget(currentStateBeforeMapping, result.target)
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

          return applyDocumentCaretMappingResult(currentState, result)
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

  const documentPane = (
    <DocumentPane
      state={editorState}
      documentWhitespaceHint={documentWhitespaceHint}
      whitespaceHintDisplay={activeWhitespaceHintDisplay}
      sourceLensDraft={sourceLensDraft}
      documentFocusRequest={
        sourceLensFocusReturnRequest + symbolPaletteController.documentFocusRequest
      }
      canCommitSourceLensDraft={canCommitSourceLensDraft}
      canOpenSourceLens={canOpenSourceLens}
      sourceLensLanguageContext={sourceLensLanguageContext}
      isSourceLensLanguageServiceDocumentSynced={isSourceLensLanguageServiceDocumentSynced}
      sourceEditorLanguageServiceSession={sourceEditorLanguageServiceSession}
      sourceEditorDiagnosticMarkers={sourceEditorDiagnosticMarkers}
      incrementalSvgRenderJob={incrementalSvgRenderJob}
      canUseDocumentIntelligence={canUseDocumentIntelligence}
      canHandleDocumentKeys={canHandleDocumentKeys}
      canCopyDocument={canCopyDocument}
      canCutDocument={canCutDocument}
      canEditDocument={canEditDocument}
      onIncrementalSvgRenderResult={handleIncrementalSvgRenderResult}
      onIncrementalSvgRenderError={handleIncrementalSvgRenderError}
      onIncrementalSvgRendererReset={handleIncrementalSvgRendererReset}
      onPagePoint={handlePreviewPagePoint}
      onPageDragStart={handlePreviewPageDragStart}
      onPageDragMove={handlePreviewPageDragMove}
      onPageDragEnd={handlePreviewPageDragEnd}
      onPageDoubleClick={handlePreviewPageDoubleClick}
      onKeyDown={handleDocumentKeyDown}
      onCopy={handleDocumentCopy}
      onCut={handleDocumentCut}
      onPaste={handleDocumentPaste}
      onCompositionStart={handleDocumentCompositionStart}
      onCompositionEnd={handleDocumentCompositionEnd}
      onInput={handleDocumentInputBridgeInput}
      onActivateDocumentSurface={handleActivateDocumentSurface}
      onOpenSourceLens={handleOpenSourceLens}
      onChangeSourceLensDraft={handleChangeSourceLensDraft}
      onCommitSourceLens={handleCommitSourceLens}
      onCancelSourceLens={handleCancelSourceLens}
      onRequestSourceLensFinish={requestSourceLensFinish}
    />
  )

  return (
    <main
      className={`app mode-${editorState.mode}`}
      data-testid="tylina-root"
      data-preview-kind={editorState.preview.kind}
      data-compile-status={editorState.compileStatus}
      data-provider-status={isProviderUnavailable ? 'unavailable' : 'available'}
      data-rendered-event={TYLINA_RENDERED_EVENT}
      data-workspace-sidebar-collapsed={isWorkspaceSidebarCollapsed ? 'true' : 'false'}
      data-titlebar-revealed={isTitlebarChromeRevealed ? 'true' : 'false'}
      onPointerMove={handleAppPointerMove}
      onPointerLeave={handleAppPointerLeave}
    >
      <WorkspaceSidebar
        model={workspaceSidebarModel}
        onRequestOpenItem={handleRequestOpenItem}
        onCreateDraft={handleCreateDraftWorkspace}
        onOpenRecentEntry={handleOpenRecentEntry}
        onDeleteRecentEntry={handleDeleteRecentEntry}
        onRenameRecentEntry={handleRenameRecentEntry}
        onOpenSourceFile={handleOpenWorkspaceSourceFile}
        onSwitchMainFile={handleSwitchWorkspaceMainFile}
        onCreateWorkspaceEntry={handleCreateWorkspaceEntry}
        onRenameWorkspaceEntry={handleRenameWorkspaceEntry}
        onDeleteWorkspaceEntry={handleDeleteWorkspaceEntry}
        onRevealWorkspacePath={handleRevealWorkspacePath}
        onShowWorkspacePathInfo={handleShowWorkspacePathInfo}
        onOpenWorkspacePath={handleOpenWorkspacePath}
        onCopyWorkspaceText={handleCopyWorkspaceText}
      />
      <AppTitlebar
        editorMode={editorState.mode}
        isWorkspaceSidebarCollapsed={isWorkspaceSidebarCollapsed}
        onToggleWorkspaceSidebar={handleToggleWorkspaceSidebar}
        onSwitchMode={handleSwitchProductMode}
      />
      <div className="editorShell">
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

        {isBrowsingWorkspaceWithoutMain ? (
          <WorkspaceNoMainDocumentSurface workspace={browsingWorkspaceRecord} />
        ) : shouldShowSplitSurface ? (
          <SplitSurface
            sourcePane={
              <SourcePane
                sourceDocument={sourcePaneState.document}
                source={sourcePaneState.source}
                sourceSelection={sourcePaneState.sourceSelection}
                diagnosticMarkers={sourceEditorDiagnosticMarkers}
                languageServiceSession={sourceEditorLanguageServiceSession}
                isLanguageServiceDocumentSynced={
                  syncedSourceEditorDocument?.uri === sourcePaneState.document.uri &&
                  syncedSourceEditorDocument.version === sourcePaneState.document.version
                }
                isActive={editorState.activeEditingSurface === 'source'}
                insertionRequest={symbolPaletteController.sourceInsertionRequest}
                onActivate={handleActivateSourceSurface}
                onChange={(source) =>
                  setEditorState((currentState) =>
                    updateEditorSourceFile(currentState, sourcePaneState.filePath, source)
                  )
                }
                onSelectSourceRange={(selection) =>
                  handleSourceSelection(sourcePaneState.filePath, sourcePaneState.source, selection)
                }
                onCaretViewportRectChange={(rect) => {
                  symbolPaletteController.recordSourceCaretViewportRect(rect)
                }}
                onInsertionApplied={(requestId) => {
                  symbolPaletteController.acknowledgeSourceInsertion(requestId)
                }}
              />
            }
            documentPane={documentPane}
          />
        ) : (
          documentPane
        )}
      </div>
      {templateGallery ? (
        <TemplateGalleryModal
          api={templateGallery}
          initialSelectedSpec={templateGalleryInitialSelectedSpec}
          isOpen={isTemplateGalleryOpen}
          onClose={() => setIsTemplateGalleryOpen(false)}
          onOpenResult={applyPersistedWorkspaceOpenResult}
        />
      ) : null}
      {exportApi ? (
        <ExportToolModal
          isOpen={exportController.isExportToolOpen}
          onClose={exportController.closeExportTool}
          onChooseDestination={exportController.chooseDestination}
          onExport={exportController.runExport}
          onPreview={exportController.previewExport}
        />
      ) : null}
      {symbolPalette ? (
        <SymbolPalettePopover
          isOpen={symbolPaletteController.isOpen}
          anchorRect={symbolPaletteController.anchorRect}
          loadSymbols={symbolPaletteController.loadSymbols}
          onClose={symbolPaletteController.close}
          onInsert={symbolPaletteController.insertSymbol}
        />
      ) : null}
      <QuickExportNotice notice={exportController.quickExportNotice} />
    </main>
  )

  function handleDocumentKeyDown(event: KeyboardEvent<HTMLElement>): void {
    if (event.defaultPrevented || isNativeCompositionKeyEvent(event)) {
      return
    }

    if (isSourceLensKeyboardEventTarget(event)) {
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

    if (isDocumentPrimaryArrowShortcut(event) && sourceSelection) {
      event.preventDefault()
      const direction = createDocumentArrowDirection(event.key)
      const granularity = createDocumentPrimaryArrowGranularity(event.key)
      if (event.shiftKey) {
        setEditorState((currentState) =>
          applyDocumentSelectionMove(currentState, direction, granularity)
        )
        return
      }

      resolveDocumentTargetMove(direction, granularity)
      return
    }

    if (
      isPendingAnchoredSourceLensTriggerKey(event.key) &&
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      !sourceLensDraft
    ) {
      event.preventDefault()
      openPendingAnchoredSourceLensTrigger(event.key)
      return
    }

    if (isDocumentWordBackspaceShortcut(event) && sourceSelection) {
      event.preventDefault()
      resolveDocumentDeletion('backspace', 'word')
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
      event.key === '<' &&
      !sourceLensDraft
    ) {
      if (openLabelTriggerSourceLens()) {
        event.preventDefault()
        return
      }

      event.preventDefault()
      resolveLabelAttachTrigger()
      return
    }

    if (event.key === 'Backspace') {
      event.preventDefault()
      resolveDocumentDeletion('backspace')
      return
    }

    if (event.key === 'Delete') {
      event.preventDefault()
      resolveDocumentDeletion('delete')
      return
    }

    if (event.key === 'Enter') {
      event.preventDefault()
      if (event.shiftKey) {
        setEditorState((currentState) => applyDocumentTextInput(currentState, '\n'))
        return
      }

      if (!sourceLensDraft && openDocumentTargetSourceLensDraft()) {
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
      if (event.shiftKey) {
        setEditorState((currentState) =>
          applyDocumentSelectionMove(currentState, direction)
        )
        return
      }

      resolveDocumentTargetMove(direction)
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

  function handleToggleWorkspaceSidebar(): void {
    setIsWorkspaceSidebarCollapsed((isCollapsed) => {
      const nextIsCollapsed = !isCollapsed
      persistWorkspaceSidebarCollapsedState(nextIsCollapsed)
      return nextIsCollapsed
    })
  }

  function handleSwitchProductMode(mode: Mode): void {
    setEditorState((currentState) => setEditorMode(currentState, mode))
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

  function handleShrinkSelection(): void {
    setEditorState((currentState) => applySelectionLadderShrink(currentState))
  }

  function handleSourceSelection(
    filePath: string,
    source: string,
    selection: SourceSelection
  ): void {
    symbolPaletteController.recordSourceSelection(filePath, selection)
    setEditorState((currentState) =>
      applySourceEditorSelection(
        currentState,
        createSourceRangeForSelection({
          source,
          mainFilePath: filePath,
          selection
        })
      )
    )
  }

}
