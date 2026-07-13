import { useCallback, useEffect, useRef, useState } from 'react'
import type { JSX, KeyboardEvent } from 'react'

import {
  TYLINA_RENDERED_EVENT,
  activateSourceEditingSurface,
  applyDocumentCaretMappingResult,
  applySelectedRenderedSelectionBoxes,
  applySelectionLadderExpansion,
  applySelectionLadderShrink,
  applySourceEditorSelection,
  applySelectedSourceRange,
  canResolveSelectedRenderedCaret,
  canResolveSelectedRenderedSelection,
  createDocumentWhitespaceHint,
  createEditorCompileRequestKey,
  createEditorCompileWorkspace,
  createRenderedEventDetail,
  createSelectedWorkspaceSourceText,
  createSourcePaneState,
  createSourceRangeForSelection,
  createSourceSelectionForRange,
  emitRenderedEvent,
  pickNextSelectionLadderRange,
  setEditorMode,
  shouldOpenDocumentSelectionLensOnEnter,
  shouldRenderDocumentSourceSelectionRange,
  switchEditorWorkspaceMainFile,
  type DocumentArrowDirection,
  type EditorState,
  type Mode,
  type SourceSelection
} from './editor/state'
import { resolveDocumentCollapsedSourceFeedback } from './document/feedback-resolution'
import { useDocumentInputHandlers } from './document/use-document-input-handlers'
import { useDocumentPlannedInput } from './document/use-document-planned-input'
import { useDocumentPageInteractions } from './document/page-interactions'
import { useDocumentTargetResolution } from './document/use-document-target-resolution'
import { createSourceLensDraftSessionKey } from './source-lens/model'
import {
  useSourceLensController,
  type SourceLensExitTargetResolver
} from './source-lens/use-source-lens-controller'
import type { SourceEditSurfaceResolver } from './editor/source-edit-surface'
import { SplitSurface } from './split/surface-ui'
import { useSourceEditorLanguageServiceSession } from './source-editor/language-service/use-session'
import {
  isSameSourceRange
} from './source-lens/app-bridge'
import { SourcePane } from './source-editor/pane-ui'
import {
  bindSourceEditorDocumentToModel,
  createSourceEditorDocument
} from './source-editor/model'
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
  resolveWorkspaceSessionSurfaceKind,
  WorkspaceSessionRestoringSurface
} from './workspace/session-surface'
import {
  WorkspaceNoMainDocumentSurface,
  type ActiveWhitespaceHintDisplay
} from './document/preview-pane'
import { DocumentPane } from './document/document-pane'
import { useEditorCompileQueue } from './compile/use-compile-queue'
import { routeDocumentKeyboardEvent } from './document/keyboard-controller'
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
import { EditorSourceRuntime } from './editor/source-repository/editor-source-runtime'
import { DocumentSourceCommands } from './editor/source-repository/document-source-commands'
import {
  projectWorkspaceSourceChange,
  projectWorkspaceSourceSnapshot
} from './editor/source-repository/editor-state-projection'
import { readWorkspaceMainSource } from './editor/workspace-source'
import { useColorTheme } from './app/color-theme'
import { FontBrowserModal } from './fonts/ui'
import { ProfilingModal } from './profiling/ui'
import { useI18n } from './app/locale'
import { navigateFromWorkspaceSidebarTool } from './workspace/sidebar-tool-navigation'
import { useDocumentPrefixArea } from './document/prefix-area/use-prefix-area'
import { ConnectedDocumentPrefixArea } from './document/prefix-area/runtime'
import { formatActiveMonacoEditor } from './source-editor/monaco/format-command'
import { DocumentStatisticsModal } from './statistics/ui'
import { AboutModal } from './about/ui'

export function App({
  initialEditorState,
  editorSourceRuntime
}: {
  initialEditorState: EditorState
  editorSourceRuntime: EditorSourceRuntime
}): JSX.Element {
  const documentIntelligence = window.tylina?.documentIntelligence
  const sourceEditorLanguageService = window.tylina?.sourceEditorLanguageService
  const editorSettings = window.tylina?.editorSettings
  const workspacePersistence = window.tylina?.workspacePersistence
  const templateGallery = window.tylina?.templateGallery
  const exportApi = window.tylina?.export
  const symbolPalette = window.tylina?.symbolPalette
  const editorTools = window.tylina?.editorTools
  const { preference: colorThemePreference, resolvedTheme } =
    useColorTheme(editorSettings)
  const { preference: localePreference, locale } = useI18n()
  const [editorState, setEditorState] = useState<EditorState>(initialEditorState)
  const editorStateRef = useRef(editorState)
  editorStateRef.current = editorState
  const editorSourceRuntimeRef = useRef(editorSourceRuntime)
  useEffect(() => {
    editorSourceRuntime.setChangeHandler((change) => {
      setEditorState((currentState) => projectWorkspaceSourceChange(currentState, change))
    })
    return () => editorSourceRuntime.setChangeHandler(null)
  }, [editorSourceRuntime])
  const documentSourceCommandsRef = useRef<DocumentSourceCommands | null>(null)
  if (!documentSourceCommandsRef.current) {
    documentSourceCommandsRef.current = new DocumentSourceCommands({
      repository: () => editorSourceRuntimeRef.current!.repository,
      getState: () => editorStateRef.current,
      setState(update) {
        const nextState = update(editorStateRef.current)
        editorStateRef.current = nextState
        setEditorState(nextState)
      }
    })
  }
  const replaceEditorState = useCallback((nextState: EditorState) => {
    const repository = editorSourceRuntimeRef.current?.syncWorkspace(nextState.workspace)
    documentSourceCommandsRef.current?.reset()
    setEditorState(
      repository
        ? projectWorkspaceSourceSnapshot(nextState, repository.getSnapshot())
        : nextState
    )
  }, [])
  const switchEditorMainFile = useCallback((filePath: string) => {
    const currentState = editorStateRef.current
    const switchedState = switchEditorWorkspaceMainFile(currentState, filePath)
    if (switchedState === currentState) {
      return
    }
    const snapshot = editorSourceRuntimeRef.current!.repository.setMainFilePath(filePath)
    documentSourceCommandsRef.current?.reset()
    setEditorState(projectWorkspaceSourceSnapshot(switchedState, snapshot))
  }, [])
  const resolveDocumentTargetMoveFromStateRef =
    useRef<SourceLensExitTargetResolver | null>(null)
  const toggleDocumentPrefixAreaRef = useRef<() => void>(() => undefined)
  const documentTargetSourceSurfaceResolverRef = useRef<SourceEditSurfaceResolver | null>(null)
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
  const [isFontBrowserOpen, setIsFontBrowserOpen] = useState(false)
  const [isProfilingOpen, setIsProfilingOpen] = useState(false)
  const [isStatisticsOpen, setIsStatisticsOpen] = useState(false)
  const [aboutVersion, setAboutVersion] = useState<string | null>(null)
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
    replaceEditorState,
    switchEditorMainFile,
    isWorkspaceSidebarCollapsed,
    onLoadSidebarCollapsed(sidebarCollapsed) {
      setIsWorkspaceSidebarCollapsed(sidebarCollapsed)
      persistWorkspaceSidebarCollapsedState(sidebarCollapsed)
    },
    hasDocumentIntelligence: Boolean(documentIntelligence)
  })
  const isBrowsingWorkspaceWithoutMain = browsingWorkspaceRecord?.mainFilePath === null
  const workspaceSessionSurfaceKind = resolveWorkspaceSessionSurfaceKind({
    hasLoadedWorkspaceSession,
    isBrowsingWorkspaceWithoutMain
  })
  const isProviderUnavailable = !documentIntelligence
  const selectedSourceFilePath = editorState.selectedSourceRange?.filePath
  const selectedSourceFile = selectedSourceFilePath
    ? editorState.workspace.files[selectedSourceFilePath]
    : null
  const sourceSelection = createSourceSelectionForRange({
    source: selectedSourceFile?.contents ?? '',
    mainFilePath: selectedSourceFilePath ?? editorState.workspace.mainFilePath,
    selectedSourceRange: editorState.selectedSourceRange
  })
  const isDocumentEditingSurfaceActive =
    (editorState.mode === 'document' || editorState.mode === 'split') &&
    editorState.activeEditingSurface === 'document'
  const canUseDocumentIntelligence =
    Boolean(documentIntelligence) && editorState.preview.kind === 'typst'
  const canHandleDocumentKeys =
    isDocumentEditingSurfaceActive &&
    canUseDocumentIntelligence
  const canEditDocument =
    isDocumentEditingSurfaceActive &&
    Boolean(documentIntelligence && sourceSelection) &&
    editorState.preview.kind === 'typst'
  const selectedWorkspaceSourceText = createSelectedWorkspaceSourceText({
    workspace: editorState.workspace,
    selectedSourceRange: editorState.selectedSourceRange
  })
  const {
    sourceLensDraft,
    sourceLensDraftRef,
    sourceLensFocusReturnRequest,
    sourceLensHistoryRequest,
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
    requestSourceLensHistory,
    handleDocumentFeedbackTarget
  } = useSourceLensController({
    editorState,
    editorStateRef,
    setEditorState,
    isDocumentEditingSurfaceActive,
    selectedWorkspaceSourceText,
    resolveDocumentTargetMoveFromStateRef,
    documentTargetSourceSurfaceResolverRef,
    insertDocumentText: (text) => {
      documentSourceCommandsRef.current?.insertText(text)
    },
    insertDocumentLineBelow: () => {
      documentSourceCommandsRef.current?.insertLineBelow()
    },
    sourceRepository: () => editorSourceRuntimeRef.current!.repository,
    documentIntelligence
  })
  const editorHistoryCommandRef = useRef<(direction: 'undo' | 'redo') => void>(() => {})
  editorHistoryCommandRef.current = (direction) => {
    if (sourceLensDraftRef.current) {
      requestSourceLensHistory(direction)
      return
    }

    const repository = editorSourceRuntimeRef.current!.repository
    if (editorStateRef.current.documentComposition || repository.hasActiveComposition()) {
      return
    }
    const state = editorStateRef.current
    const filePath = state.activeEditingSurface === 'source'
      ? createSourcePaneState(state).filePath
      : state.selectedSourceRange?.filePath
    if (!filePath) {
      return
    }
    void repository[direction](filePath)
  }
  useEffect(() => {
    const commands = window.tylina?.editorCommands
    if (!commands) {
      return
    }
    const disposeUndo = commands.onUndo(() => editorHistoryCommandRef.current('undo'))
    const disposeRedo = commands.onRedo(() => editorHistoryCommandRef.current('redo'))
    const disposePrefix = commands.onTogglePrefixArea(() => toggleDocumentPrefixAreaRef.current())
    const disposeFormat = commands.onFormatDocument(() => {
      const state = editorStateRef.current
      if (sourceLensDraftRef.current || state.activeEditingSurface === 'source') {
        formatActiveMonacoEditor()
      }
    })
    return () => [disposeUndo, disposeRedo, disposePrefix, disposeFormat]
      .forEach((dispose) => dispose())
  }, [])
  const documentPlannedInput = useDocumentPlannedInput({
    documentIntelligence,
    editorStateRef,
    sourceCommands: documentSourceCommandsRef.current
  })
  const {
    handleDocumentPaste,
    handleDocumentCopy,
    handleDocumentCut,
    handleDocumentCompositionStart,
    handleDocumentCompositionUpdate,
    handleDocumentCompositionEnd,
    handleDocumentInputBridgeInput
  } = useDocumentInputHandlers({
    editorState,
    sourceSelection,
    sourceCommands: documentSourceCommandsRef.current,
    insertText: documentPlannedInput.insertText,
    commitComposition: documentPlannedInput.commitComposition,
    pendingAnchoredSourceLensTriggerRef
  })
  const activeWhitespaceHintDisplay: ActiveWhitespaceHintDisplay | null =
    whitespaceHintDisplay === 'off' ? null : whitespaceHintDisplay
  const documentWhitespaceHint = activeWhitespaceHintDisplay
    ? createDocumentWhitespaceHint(editorState)
    : null
  const projectedSourcePaneState = createSourcePaneState(editorState)
  const sourceRepository = editorSourceRuntimeRef.current.repository
  const sourcePaneModel = sourceRepository.getModel(projectedSourcePaneState.filePath)
  const sourcePaneState = {
    ...projectedSourcePaneState,
    source: sourcePaneModel.getValue(),
    document: bindSourceEditorDocumentToModel(
      projectedSourcePaneState.document,
      sourcePaneModel
    )
  }
  const statisticsDocument = createSourceEditorDocument({
    workspace: editorState.workspace,
    filePath: editorState.workspace.mainFilePath
  })
  const statisticsSessionKey = `${editorState.workspace.rootPath}\u0000${editorState.workspace.mainFilePath}`
  const statisticsSessionRef = useRef({
    key: statisticsSessionKey,
    startedAt: Date.now()
  })
  if (statisticsSessionRef.current.key !== statisticsSessionKey) {
    statisticsSessionRef.current = { key: statisticsSessionKey, startedAt: Date.now() }
  }
  const {
    diagnosticMarkers: sourceEditorDiagnosticMarkers,
    compileStatus: tinymistCompileStatus,
    session: sourceEditorLanguageServiceSession,
    syncedDocument: syncedSourceEditorDocument
  } = useSourceEditorLanguageServiceSession({
    api: sourceEditorLanguageService,
    editorState,
    sourceLensLanguageContext,
    sourcePaneState,
    isWorkspaceSessionReady: hasLoadedWorkspaceSession,
    isBrowsingWorkspaceWithoutMain
  })
  const isSourceLensLanguageServiceDocumentSynced = Boolean(
    sourceLensLanguageContext &&
      syncedSourceEditorDocument?.uri === sourceLensLanguageContext.document.uri &&
      syncedSourceEditorDocument.version === sourceLensLanguageContext.document.version
  )
  const documentPrefixArea = useDocumentPrefixArea({
    api: documentIntelligence,
    repository: sourceRepository,
    state: editorState,
    stateRef: editorStateRef,
    setState: setEditorState,
    available:
      hasLoadedWorkspaceSession &&
      !isBrowsingWorkspaceWithoutMain &&
      !sourceLensDraft &&
      (editorState.mode === 'document' || editorState.mode === 'split') &&
      editorState.preview.kind === 'typst'
  })
  toggleDocumentPrefixAreaRef.current = documentPrefixArea.toggle
  documentTargetSourceSurfaceResolverRef.current = documentPrefixArea.openForSourceEdit
  const symbolPaletteController = useSymbolPaletteController({
    api: symbolPalette,
    hasActiveSourceLens: Boolean(sourceLensDraft),
    languageServiceSession: sourceEditorLanguageServiceSession,
    editorStateRef,
    setEditorState,
    sourceRepository: () => editorSourceRuntimeRef.current!.repository,
    documentIntelligence
  })
  const exportController = useExportController({
    api: exportApi,
    session: sourceEditorLanguageServiceSession,
    workspace: editorState.workspace,
    canExport: !isBrowsingWorkspaceWithoutMain && editorState.preview.kind === 'typst'
  })
  const workspaceSidebarModel = createWorkspaceSidebarModel({
    workspaces: hasLoadedWorkspaceSession ? [editorState.workspace] : [],
    browsingWorkspace: hasLoadedWorkspaceSession ? browsingWorkspaceRecord : null,
    activeWorkspaceRootPath: hasLoadedWorkspaceSession
      ? browsingWorkspaceRecord?.rootPath ?? editorState.workspace.rootPath
      : undefined,
    activeFilePath: hasLoadedWorkspaceSession
      ? browsingWorkspaceRecord
        ? browsingWorkspaceRecord.activeSourceFilePath ?? undefined
        : sourcePaneState.filePath
      : undefined,
    recentEntries: workspaceRecentEntries,
    isCollapsed: isWorkspaceSidebarCollapsed,
    locale
  })
  const shouldShowSplitSurface = editorState.mode === 'split' || editorState.mode === 'source'
  const activeWorkspaceTitle = hasLoadedWorkspaceSession
    ? createActiveWorkspaceTitle({
        recentEntries: workspaceRecentEntries,
        identity: {
          rootPath: browsingWorkspaceRecord?.rootPath ?? editorState.workspace.rootPath,
          mainFilePath:
            browsingWorkspaceRecord?.mainFilePath ?? editorState.workspace.mainFilePath
        },
        locale
      })
    : 'Tylina'
  const canCopyDocument = isDocumentEditingSurfaceActive && Boolean(selectedWorkspaceSourceText)
  const canCutDocument = canEditDocument && Boolean(selectedWorkspaceSourceText)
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
    editorStateRef,
    setEditorState,
    sourceLensDraftRef
  })
  const {
    resolveDocumentTargetMove,
    resolveDocumentTargetMoveFromState,
    resolveDocumentSelectionMove,
    resolveDocumentDeletion,
    toggleDocumentInlineStyle,
    resolveLabelAttachTrigger
  } = useDocumentTargetResolution({
    documentIntelligence,
    editorStateRef,
    setEditorState,
    sourceCommands: documentSourceCommandsRef.current,
    openSourceLensDraft,
    openDocumentPrefixForBoundaryMove: documentPrefixArea.openForDocumentBoundaryMove,
    openDocumentPrefixForMove: documentPrefixArea.openForDocumentMove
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
    if (!editorTools) return
    const stopFonts = editorTools.onShowFonts(() => setIsFontBrowserOpen(true))
    const stopProfiling = editorTools.onShowProfiling(() => setIsProfilingOpen(true))
    const stopStatistics = editorTools.onShowStatistics(() => setIsStatisticsOpen(true))
    const stopAbout = editorTools.onShowAbout((payload) => setAboutVersion(payload.version))
    return () => {
      stopFonts()
      stopProfiling()
      stopStatistics()
      stopAbout()
    }
  }, [editorTools])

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
      workspace.files[selectedRange.filePath]?.contents ?? readWorkspaceMainSource(editorState.workspace)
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
          currentStateBeforeMapping.activeEditingSurface === 'document' &&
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
            currentState.activeEditingSurface !== 'document' ||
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
    editorState.activeEditingSurface,
    editorState.compileStatus,
    editorState.preview.kind,
    Boolean(
      editorState.sourceLensPreview ||
      editorState.documentComposition ||
      editorState.documentAnchor
    ),
    createEditorCompileRequestKey(editorState),
    editorState.workspace.renderGeneration,
    editorState.workspace.sourceRevision,
    editorState.selectedSourceRange?.filePath,
    editorState.selectedSourceRange?.start.offset,
    editorState.selectedSourceRange?.end.offset
  ])

  const documentPrefixAreaNode = (
    <ConnectedDocumentPrefixArea
      state={editorState}
      repository={sourceRepository}
      controller={documentPrefixArea}
      diagnosticMarkers={sourceEditorDiagnosticMarkers}
      languageServiceSession={sourceEditorLanguageServiceSession}
      onUndo={() => editorHistoryCommandRef.current('undo')}
      onRedo={() => editorHistoryCommandRef.current('redo')}
    />
  )

  const documentPane = (
    <DocumentPane
      state={editorState}
      documentWhitespaceHint={documentWhitespaceHint}
      whitespaceHintDisplay={activeWhitespaceHintDisplay}
      prefixArea={documentPrefixAreaNode}
      sourceLensDraft={sourceLensDraft}
      sourceLensHistoryRequest={sourceLensHistoryRequest}
      documentFocusRequest={
        sourceLensFocusReturnRequest +
        symbolPaletteController.documentFocusRequest +
        documentPrefixArea.documentFocusRequest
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
      onCompositionUpdate={handleDocumentCompositionUpdate}
      onCompositionEnd={handleDocumentCompositionEnd}
      onInput={handleDocumentInputBridgeInput}
      onContextMenu={handleDocumentContextMenu}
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
      data-color-theme={resolvedTheme}
      data-color-theme-preference={colorThemePreference}
      data-locale={locale}
      data-locale-preference={localePreference}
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
        tooling={{
          session: sourceEditorLanguageServiceSession,
          workspace: editorState.workspace,
          document: sourcePaneState.document,
          onNavigate: handleSidebarToolNavigate
        }}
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

        {workspaceSessionSurfaceKind === 'restoring' ? (
          <WorkspaceSessionRestoringSurface />
        ) : workspaceSessionSurfaceKind === 'workspace-empty' ? (
          <WorkspaceNoMainDocumentSurface workspace={browsingWorkspaceRecord} />
        ) : shouldShowSplitSurface ? (
          <SplitSurface
            sourcePane={
              <SourcePane
                sourceDocument={sourcePaneState.document}
                model={sourcePaneModel}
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
                onCompositionStart={() => {
                  sourceRepository.beginComposition(sourcePaneState.filePath)
                }}
                onCompositionEnd={() => {
                  sourceRepository.endComposition(sourcePaneState.filePath)
                }}
                onUndo={() => editorHistoryCommandRef.current('undo')}
                onRedo={() => editorHistoryCommandRef.current('redo')}
                onSelectSourceRange={(selection) =>
                  handleSourceSelection(sourcePaneState.filePath, sourcePaneModel.getValue(), selection)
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
      <FontBrowserModal
        isOpen={isFontBrowserOpen}
        session={sourceEditorLanguageServiceSession}
        workspace={editorState.workspace}
        document={sourcePaneState.document}
        onClose={() => setIsFontBrowserOpen(false)}
        onCopy={handleCopyWorkspaceText}
      />
      <ProfilingModal
        isOpen={isProfilingOpen}
        session={sourceEditorLanguageServiceSession}
        workspace={editorState.workspace}
        document={sourcePaneState.document}
        loadTraceUrl={editorTools?.loadProfilingTrace ?? rejectUnavailableTraceTransport}
        onClose={() => setIsProfilingOpen(false)}
      />
      <DocumentStatisticsModal
        isOpen={isStatisticsOpen}
        session={sourceEditorLanguageServiceSession}
        workspace={editorState.workspace}
        document={statisticsDocument}
        source={statisticsDocument.text}
        compileStatus={tinymistCompileStatus}
        sessionStartedAt={statisticsSessionRef.current.startedAt}
        onClose={() => setIsStatisticsOpen(false)}
      />
      <AboutModal version={aboutVersion} onClose={() => setAboutVersion(null)} />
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
    routeDocumentKeyboardEvent(event, {
      hasSourceSelection: Boolean(sourceSelection),
      hasSourceLens: Boolean(sourceLensDraft),
      canOpenSourceLens,
      shouldOpenSelectionLensOnEnter: shouldOpenDocumentSelectionLensOnEnter(editorState),
      history: (direction) => editorHistoryCommandRef.current(direction),
      sourceCommands: {
        insertLineBelow: () => documentSourceCommandsRef.current!.insertLineBelow(),
        insertText: documentPlannedInput.insertText,
        wrapSelection: (marker) => documentSourceCommandsRef.current!.wrapSelection(marker)
      },
      targetResolution: {
        resolveDocumentTargetMove,
        resolveDocumentSelectionMove,
        resolveDocumentDeletion,
        toggleDocumentInlineStyle,
        resolveLabelAttachTrigger
      },
      sourceLens: {
        openPendingTrigger: openPendingAnchoredSourceLensTrigger,
        openLabelTrigger: openLabelTriggerSourceLens,
        openDocumentTarget: openDocumentTargetSourceLensDraft,
        openSelection: handleOpenSourceLens
      },
      expandSelection: handleExpandSelection,
      shrinkSelection: handleShrinkSelection
    })
  }

  function handleActivateDocumentSurface(): void {
    documentPrefixArea.activateDocument()
  }

  function handleDocumentContextMenu(): void {
    const commands = window.tylina?.editorCommands
    if (!commands) {
      return
    }

    const state = editorStateRef.current
    const selectedText = createSelectedWorkspaceSourceText({
      workspace: state.workspace,
      selectedSourceRange: state.selectedSourceRange
    })
    void commands
      .showDocumentContextMenu({
        selectedText: selectedText ?? '',
        canEdit:
          Boolean(documentIntelligence && state.selectedSourceRange) &&
          state.preview.kind === 'typst' &&
          sourceLensDraftRef.current === null
      })
      .then((result) => {
        if (result?.command === 'cut') {
          documentSourceCommandsRef.current?.cut()
        } else if (result?.command === 'paste' && result.text) {
          documentSourceCommandsRef.current?.paste(result.text)
        }
      })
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

  function handleSidebarToolNavigate(
    filePath: string,
    selection: SourceSelection
  ): void {
    navigateFromWorkspaceSidebarTool({
      documentIntelligence,
      editorStateRef,
      setEditorState,
      filePath,
      selection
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

function rejectUnavailableTraceTransport(): Promise<ArrayBuffer> {
  return Promise.reject(new Error('Desktop profiling trace transport is unavailable'))
}
