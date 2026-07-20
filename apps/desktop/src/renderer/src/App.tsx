import { useCallback, useEffect, useRef, useState, type JSX, type KeyboardEvent } from 'react'
import type { SourceCommandKind } from '@tylina/document-intelligence'
import type { InsertImageCommand } from '../../shared/editor-commands'
import {
  TYLINA_RENDERED_EVENT,
  activateSourceEditingSurface,
  applySelectedRenderedSelectionBoxes,
  applySelectedSourceRange,
  canAcceptDocumentInput,
  createDocumentWhitespaceHint,
  createRenderedEventDetail,
  createSelectedWorkspaceSourceText,
  createSourcePaneState,
  createSourceSelectionForRange,
  emitRenderedEvent,
  setEditorMode,
  shouldOpenDocumentSelectionLensOnEnter,
  switchEditorWorkspaceMainFile,
  type DocumentArrowDirection,
  type EditorState,
  type Mode,
  type SourceSelection
} from './editor/state'
import { useDocumentInputHandlers } from './document/use-document-input-handlers'
import { useDocumentPlannedInput } from './document/use-document-planned-input'
import { useDocumentPageInteractions } from './document/page-interactions'
import { useDocumentContextChrome } from './document/use-document-context-chrome'
import { useDocumentBlockActions } from './document/use-document-block-actions'
import { useDocumentLinkEditor } from './document/use-document-link-editor'
import { useDocumentTargetResolution } from './document/use-document-target-resolution'
import { createSourceLensDraftSessionKey } from './source-lens/model'
import { useSourceLensController, type SourceLensExitTargetResolver } from './source-lens/use-source-lens-controller'
import type { SourceEditSurfaceResolver } from './editor/source-edit-surface'
import { SplitSurface } from './split/surface-ui'
import { useSourceEditorLanguageServiceSession } from './source-editor/language-service/use-session'
import { ConnectedSourcePane } from './source-editor/connected-pane'
import { bindSourceEditorDocumentToModel } from './source-editor/model'
import { TemplateGalleryModal } from './templates/gallery/ui'
import { ExportToolModal } from './export/tool-ui'
import { useExportController } from './export/use-export-controller'
import { QuickExportNotice } from './export/quick-notice'
import { SymbolPalettePopover } from './symbols/ui'
import { useSymbolPaletteController } from './symbols/use-symbol-palette-controller'
import { WorkspaceSidebar } from './workspace/sidebar-ui'
import { createWorkspaceSidebarModel } from './workspace/ui-model'
import { createActiveWorkspaceTitle } from './workspace/current-entry'
import { useHelpDocumentOpen, useWorkspaceSession } from './workspace/session-hooks'
import { resolveWorkspaceSessionSurfaceKind, WorkspaceSessionRestoringSurface } from './workspace/session-surface'
import { WorkspaceNoMainDocumentSurface, type ActiveWhitespaceHintDisplay } from './document/preview-pane'
import { DocumentPane } from './document/document-pane'
import { useEditorCompileQueue } from './compile/use-compile-queue'
import { routeDocumentKeyboardEvent } from './document/keyboard-controller'
import { AppTitlebar, createWindowDocumentTitle, useAppTitlebarChrome } from './app/chrome'
import { EditorAvailabilityNotices } from './app/editor-availability-notices'
import { useWhitespaceHintDisplay } from './app/whitespace-hints'
import { useDocumentBlockControlMode } from './app/document-block-controls'
import { useMathConversionPreference } from './app/math-conversion'
import { EditorSourceRuntime } from './editor/source-repository/editor-source-runtime'
import { DocumentSourceCommands } from './editor/source-repository/document-source-commands'
import { projectWorkspaceSourceChange, projectWorkspaceSourceSnapshot } from './editor/source-repository/editor-state-projection'
import { useColorTheme } from './app/color-theme'
import { useI18n } from './app/locale'
import { useWorkspaceSidebarToolNavigation } from './workspace/use-sidebar-tool-navigation'
import { useInitialCompileFailureSplit } from './workspace/use-initial-compile-failure-split'
import { useWorkspaceViewCommands } from './workspace/use-workspace-view-commands'
import { useWorkspaceFileMenu } from './workspace/use-workspace-file-menu'
import { useApplicationLifecycle } from './workspace/use-application-lifecycle'
import { WorkspaceSaveNotice } from './workspace/save-notice'
import { useDocumentPrefixArea } from './document/prefix-area/use-prefix-area'
import { ConnectedDocumentPrefixArea } from './document/prefix-area/runtime'
import {
  formatActiveMonacoEditor,
  moveFindInActiveMonacoEditor,
  showFindInActiveMonacoEditor
} from './source-editor/monaco/active-editor-command'
import { ConnectedWorkspaceHistoryRuntime } from './history/connected-runtime'
import { isWorkspaceHistoryAvailable as resolveWorkspaceHistoryAvailability } from './history/model'
import { openDocumentContextMenu } from './document/context-menu'
import { createDocumentSelectionLadderController } from './document/selection-ladder-controller'
import { selectSourceEditorRange } from './source-editor/selection'
import { ConnectedEditorToolsRuntime } from './app/editor-tools-runtime'
import { useVisualSourceTools, VisualSourceToolModals } from './editor-tools/visual-source-tools'
import { recordVisualSourceToolSelection } from './editor-tools/visual-source-tool-routing'
import { useBibliographyController } from './bibliography/use-controller'
import { useDocumentRenderedFeedbackMapping, useSourceDocumentMirrorFeedback } from './document/use-rendered-source-feedback'
import { ConnectedWorkspaceTerminalLayout } from './workspace-terminal/runtime'
import { useImagePasteController } from './images/use-image-paste-controller'
import { ImagePasteNotice } from './images/notice'
import { usePresenterController } from './presenter/use-presenter-controller'
import { PresenterSpeakerView } from './presenter/speaker-view'
import { firstPresenterPage, isLandscapePresenterPage } from './presenter/model'
import { useEditorCommandSubscriptions } from './app/use-editor-command-subscriptions'
import { useInsertMarkupAction } from './app/insert-markup'
import { executeSourceCommand } from './editor/source-command'
import { isSameSourceRange } from './editor/source-range'
import { createEditorClipboardController } from './clipboard/controller'
import { ConnectedContentImportTool, useContentPasteSession } from './content-import/runtime'
import { QuickInsertRuntime } from './quick-insert/runtime'
import { useDocumentFind } from './document/find/use-document-find'
export function App({ initialEditorState, editorSourceRuntime }: {
  initialEditorState: EditorState
  editorSourceRuntime: EditorSourceRuntime
}): JSX.Element {
  const documentIntelligence = window.tylina?.documentIntelligence
  const sourceEditorLanguageService = window.tylina?.sourceEditorLanguageService
  const editorSettings = window.tylina?.editorSettings
  const workspacePersistence = window.tylina?.workspacePersistence
  const workspaceHistory = window.tylina?.workspaceHistory
  const templateGallery = window.tylina?.templateGallery
  const exportApi = window.tylina?.export
  const symbolPalette = window.tylina?.symbolPalette
  const editorTools = window.tylina?.editorTools
  const workspaceTerminal = window.tylina?.workspaceTerminal
  const applicationMenu = window.tylina?.applicationMenu
  const applicationLifecycle = window.tylina?.applicationLifecycle
  const presenterApi = window.tylina?.presenter
  const contentImportApi = window.tylina?.contentImport
  const { preference: colorThemePreference, resolvedTheme } =
    useColorTheme(editorSettings)
  const { preference: localePreference, locale, t } = useI18n()
  const [editorState, setEditorState] = useState<EditorState>(initialEditorState)
  const [quickInsertOpenRequestId, setQuickInsertOpenRequestId] = useState(0)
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
  const executeCurrentSourceCommand = useCallback((command: SourceCommandKind): void => {
    void executeSourceCommand({
      api: documentIntelligence,
      command,
      state: editorStateRef.current,
      repository: editorSourceRuntimeRef.current!.repository,
      documentCommands: documentSourceCommandsRef.current!
    })
  }, [documentIntelligence])
  const executeCurrentTextColor = useCallback((color: string): void => {
    void executeSourceCommand({
      api: documentIntelligence,
      command: 'setTextColor',
      value: color,
      state: editorStateRef.current,
      repository: editorSourceRuntimeRef.current!.repository,
      documentCommands: documentSourceCommandsRef.current!
    })
  }, [documentIntelligence])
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
  const workspaceView = useWorkspaceViewCommands({ applicationMenu, setEditorState })
  const {
    isWorkspaceSidebarCollapsed,
    isSlidesModeEnabled, setSlidesModeEnabled, setWorkspaceSidebarCollapsed,
    openSplitViewForRecovery,
    toggleWorkspaceSidebar
  } = workspaceView
  const whitespaceHintDisplay = useWhitespaceHintDisplay(editorSettings)
  const documentBlockControlMode = useDocumentBlockControlMode(editorSettings)
  const { mode: mathConversionMode, setMode: setMathConversionMode } =
    useMathConversionPreference(editorSettings)
  const { isTitlebarChromeRevealed, handleAppPointerMove, handleAppPointerLeave } =
    useAppTitlebarChrome()
  const [isTemplateGalleryOpen, setIsTemplateGalleryOpen] = useState(false)
  const [isWorkspaceTerminalMaximized, setIsWorkspaceTerminalMaximized] = useState(false)
  const [isWorkspaceTerminalOpen, setIsWorkspaceTerminalOpen] = useState(false)
  const [workspaceHistoryOpenRequestId, setWorkspaceHistoryOpenRequestId] = useState(0)
  const [templateGalleryInitialSelectedSpec, setTemplateGalleryInitialSelectedSpec] = useState<string | null>(null)
  const {
    workspaceRecentEntries,
    browsingWorkspaceRecord,
    workspaceFolderPaths,
    hasLoadedWorkspaceSession,
    hasUnsavedChanges,
    workspaceSaveIssue,
    applyPersistedWorkspaceOpenResult,
    prepareApplicationClose,
    handleOpenTypstPath,
    handleRequestOpenItem,
    handleSaveWorkspace,
    handleSaveWorkspaceAs,
    handleCreateDraftWorkspace,
    handleOpenRecentEntry,
    handleDeleteRecentEntry,
    handleRenameRecentEntry,
    handleSwitchWorkspaceMainFile,
    handleToggleWorkspaceMainFile,
    handleOpenWorkspaceSourceFile,
    handleToggleDocumentFileInvisible,
    handleToggleDocumentFileFocus,
    handleCreateWorkspaceEntry,
    handleRenameWorkspaceEntry,
    handleMoveWorkspaceEntry,
    handleImportWorkspaceEntries,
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
    onLoadSidebarCollapsed: setWorkspaceSidebarCollapsed,
    hasDocumentIntelligence: Boolean(documentIntelligence)
  })
  useApplicationLifecycle({
    api: applicationLifecycle,
    ready: hasLoadedWorkspaceSession,
    prepareClose: prepareApplicationClose,
    openTypstPath: handleOpenTypstPath
  })
  const isBrowsingWorkspaceWithoutMain = browsingWorkspaceRecord?.mainFilePath === null
  const workspaceSourceSnapshot = editorSourceRuntimeRef.current.repository.getSnapshot()
  useInitialCompileFailureSplit({
    compileStatus: editorState.compileStatus,
    enabled: hasLoadedWorkspaceSession && !isBrowsingWorkspaceWithoutMain,
    sessionKey: `${workspaceSourceSnapshot.id}\u0000${editorState.workspace.mainFilePath}`,
    onOpenSplit: openSplitViewForRecovery
  })
  const isWorkspaceHistoryAvailable = resolveWorkspaceHistoryAvailability({
    hasWorkspaceHistoryApi: Boolean(workspaceHistory),
    hasLoadedWorkspaceSession,
    isBrowsingWorkspaceWithoutMain
  })
  useWorkspaceFileMenu({
    applicationMenu,
    canSave: hasLoadedWorkspaceSession && browsingWorkspaceRecord === null,
    canShowHistory: isWorkspaceHistoryAvailable,
    recentEntries: workspaceRecentEntries,
    onNewDraft: handleCreateDraftWorkspace,
    onOpenWorkspaceItem: handleRequestOpenItem,
    onOpenRecentEntry: handleOpenRecentEntry,
    onSave: handleSaveWorkspace,
    onSaveAs: handleSaveWorkspaceAs
  })
  useHelpDocumentOpen(window.tylina?.helpDocuments, hasLoadedWorkspaceSession, applyPersistedWorkspaceOpenResult)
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
  const canEditDocument = canAcceptDocumentInput({
    state: editorState,
    hasDocumentIntelligence: Boolean(documentIntelligence),
    hasCanonicalSelection: Boolean(sourceSelection)
  })
  const selectedWorkspaceSourceText = createSelectedWorkspaceSourceText({
    workspace: editorState.workspace,
    selectedSourceRange: editorState.selectedSourceRange
  })
  const {
    sourceLensDraft,
    sourceLensDraftRef,
    sourceLensFocusReturnRequest,
    sourceLensHistoryRequest,
    sourceLensPendingFinish,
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
    handleDismissSourceLens,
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
  const documentFind = useDocumentFind({
    applicationMenu,
    provider: documentIntelligence,
    state: editorState,
    sourceEditingActive:
      editorState.activeEditingSurface === 'source' || Boolean(sourceLensDraft),
    sourceLensActive: Boolean(sourceLensDraft),
    showSourceFind: showFindInActiveMonacoEditor,
    moveSourceFind: moveFindInActiveMonacoEditor
  })
  const {
    session: contentPasteSession,
    sessionRef: contentPasteSessionRef,
    updateSession: updateContentPasteSession
  } = useContentPasteSession({
    state: editorState,
    hasSourceLens: Boolean(sourceLensDraft)
  })
  const editorHistoryCommandRef = useRef<(direction: 'undo' | 'redo') => void>(() => {})
  const insertImageCommandRef = useRef<(command: InsertImageCommand) => void>(() => {})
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
    void repository[direction](filePath ?? state.workspace.mainFilePath)
  }
  const documentPlannedInput = useDocumentPlannedInput({
    documentIntelligence,
    editorStateRef,
    sourceCommands: documentSourceCommandsRef.current
  })
  const documentInputHandlers = useDocumentInputHandlers({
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
  const imagePasteController = useImagePasteController({
    workspacePersistence,
    languageServiceSession: sourceEditorLanguageServiceSession,
    hasActiveSourceLens: Boolean(sourceLensDraft),
    editorStateRef,
    setEditorState,
    sourceRepository: () => editorSourceRuntimeRef.current!.repository,
    restorePrefixFocus: documentPrefixArea.requestFocus,
    t
  })
  const clipboardController = createEditorClipboardController({
    editorState: () => editorStateRef.current,
    sourceCommands: documentSourceCommandsRef.current,
    hasActiveSourceLens: () => Boolean(sourceLensDraftRef.current),
    documentIntelligence,
    workspacePersistence,
    sourceRepository: () => editorSourceRuntimeRef.current.repository,
    mathConversionMode: () => mathConversionMode,
    pasteSession: () => contentPasteSessionRef.current,
    onPasteSessionChange: updateContentPasteSession
  })
  insertImageCommandRef.current = imagePasteController.insertImage
  const symbolPaletteController = useSymbolPaletteController({
    api: symbolPalette,
    hasActiveSourceLens: Boolean(sourceLensDraft),
    sourceLensLanguageContext,
    languageServiceSession: sourceEditorLanguageServiceSession,
    editorStateRef,
    setEditorState,
    sourceRepository: () => editorSourceRuntimeRef.current!.repository,
    documentIntelligence
  })
  const visualSourceTools = useVisualSourceTools({
    showApi: editorTools,
    documentIntelligence,
    mathConversionMode,
    onMathConversionModeChange: setMathConversionMode,
    editorState,
    hasActiveSourceLens: Boolean(sourceLensDraft),
    editorStateRef,
    setEditorState,
    sourceRepository: () => editorSourceRuntimeRef.current!.repository,
    restorePrefixFocus: documentPrefixArea.requestFocus
  })
  const {
    quiver: quiverController,
    math: mathEditorController,
    table: tableEditorController,
    mermaid: mermaidEditorController,
    documentSetup: documentSetupController
  } = visualSourceTools
  const bibliographyController = useBibliographyController({
    api: documentIntelligence,
    hasActiveSourceLens: Boolean(sourceLensDraft),
    editorStateRef,
    setEditorState,
    sourceRepository: () => editorSourceRuntimeRef.current!.repository,
    restorePrefixFocus: documentPrefixArea.requestFocus
  })
  const sidebarToolNavigation = useWorkspaceSidebarToolNavigation({
    documentIntelligence,
    editorStateRef,
    setEditorState
  })
  const exportController = useExportController({
    api: exportApi,
    session: sourceEditorLanguageServiceSession,
    workspace: editorState.workspace,
    canExport: !isBrowsingWorkspaceWithoutMain && editorState.preview.kind === 'typst'
  })
  const hasTransientPresenterEditor = useCallback(() => {
    const repository = editorSourceRuntimeRef.current!.repository
    return Boolean(
      sourceLensDraftRef.current ||
      editorStateRef.current.documentComposition ||
      repository.hasActiveComposition()
    )
  }, [sourceLensDraftRef])
  const presenterController = usePresenterController({
    api: presenterApi,
    exportApi,
    documentIntelligence,
    languageServiceSession: sourceEditorLanguageServiceSession,
    editorStateRef,
    sourceRepository: () => editorSourceRuntimeRef.current!.repository,
    hasTransientEditor: hasTransientPresenterEditor,
    locale
  })
  const firstRenderedPage = editorState.preview.kind === 'typst'
    ? firstPresenterPage(editorState.preview.svgPages)
    : undefined
  const isPresenterAvailable = Boolean(
    presenterApi && isLandscapePresenterPage(firstRenderedPage)
  )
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
    workspaceFolderPaths,
    isCollapsed: isWorkspaceSidebarCollapsed,
    locale,
    documentFileNavigationPolicy: editorState.documentFileNavigationPolicy,
    activeWorkspaceHasUnsavedChanges: hasUnsavedChanges
  })
  const shouldShowSplitSurface = editorState.mode === 'split' || editorState.mode === 'source'
  useEffect(() => {
    applicationMenu?.updateDisplayState({
      splitView: shouldShowSplitSurface,
      slidesMode: isSlidesModeEnabled,
      sidebarVisible: !isWorkspaceSidebarCollapsed,
      terminalVisible: isWorkspaceTerminalOpen
    })
  }, [
    applicationMenu,
    isWorkspaceSidebarCollapsed,
    isSlidesModeEnabled,
    isWorkspaceTerminalOpen,
    shouldShowSplitSurface
  ])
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
  const workspaceSaveIssueMessage = workspaceSaveIssue?.kind === 'conflict'
    ? t('workspace.saveConflict', {
        name: workspaceSaveIssue.paths[0]?.split(/[\\/]/u).at(-1) ?? activeWorkspaceTitle
      })
    : workspaceSaveIssue?.kind === 'read-only'
      ? t('workspace.saveReadOnly')
      : workspaceSaveIssue
      ? t('workspace.saveFailed', {
          detail: workspaceSaveIssue.detail ?? activeWorkspaceTitle
        })
      : ''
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
    renderedPositionPreferenceRef,
    handlePreviewPageDragStart, handlePreviewPageDragMove,
    handlePreviewPageDragEnd, handlePreviewPageDoubleClick,
    handlePreviewPagePoint, handlePreviewPageFollowLink
  } = useDocumentPageInteractions({
    documentIntelligence,
    editorStateRef,
    setEditorState,
    sourceLensDraftRef
  })
  const documentContextChrome = useDocumentContextChrome({
    api: documentIntelligence,
    state: editorState,
    stateRef: editorStateRef,
    mode: documentBlockControlMode
  })
  const documentLinkEditor = useDocumentLinkEditor({
    api: documentIntelligence, state: editorState, stateRef: editorStateRef,
    repository: editorSourceRuntimeRef.current!.repository, documentCommands: documentSourceCommandsRef.current!
  })
  const documentBlockActions = useDocumentBlockActions({
    api: documentIntelligence,
    state: editorState,
    stateRef: editorStateRef,
    sourceRepository: () => editorSourceRuntimeRef.current!.repository,
    documentCommands: () => documentSourceCommandsRef.current!,
    clearHover: documentContextChrome.clearHover,
    executeCurrentCommand: executeCurrentSourceCommand,
    selectBlockTarget: (target) => setEditorState((current) =>
      applySelectedRenderedSelectionBoxes(applySelectedSourceRange(current, target.context.range), target.boxes)),
    openSourceLensDraft,
    copyText: handleCopyWorkspaceText,
    requestQuickInsert: () => setQuickInsertOpenRequestId((requestId) => requestId + 1)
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
    hasSourceLens: () => Boolean(sourceLensDraftRef.current),
    openSourceLensDraft,
    openDocumentPrefixForBoundaryMove: documentPrefixArea.openForDocumentBoundaryMove,
    openDocumentPrefixForMove: documentPrefixArea.openForDocumentMove
  })
  resolveDocumentTargetMoveFromStateRef.current = resolveDocumentTargetMoveFromState
  const insertMarkup = useInsertMarkupAction({
    editorStateRef,
    sourceLensDraftRef,
    documentSourceCommandsRef
  })
  useEditorCommandSubscriptions(window.tylina?.editorCommands, {
    onUndo: () => editorHistoryCommandRef.current('undo'),
    onRedo: () => editorHistoryCommandRef.current('redo'),
    onTogglePrefixArea: () => toggleDocumentPrefixAreaRef.current(),
    onInsertMarkup: insertMarkup,
    onInsertImage: (command) => insertImageCommandRef.current(command),
    onPaste: clipboardController.paste,
    onFormat: executeCurrentSourceCommand,
    onFormatDocument: () => {
      const state = editorStateRef.current
      if (
        sourceLensDraftRef.current ||
        state.activeEditingSurface === 'source' ||
        state.activeEditingSurface === 'prefix'
      ) {
        formatActiveMonacoEditor()
      }
    }
  })
  const selectionLadderController = createDocumentSelectionLadderController({
    api: documentIntelligence,
    state: editorState,
    setState: setEditorState
  })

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

  const documentRenderedFeedback = useDocumentRenderedFeedbackMapping({
    documentIntelligence,
    editorState,
    editorStateRef,
    setEditorState,
    renderedPositionPreferenceRef,
    onDocumentFeedbackTarget: handleDocumentFeedbackTarget
  })
  const sourceDocumentMirror = useSourceDocumentMirrorFeedback({
    documentIntelligence,
    editorState
  })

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
      slidesModeEnabled={isSlidesModeEnabled} slidesModePresenterAvailable={isPresenterAvailable}
      onEnterSlidesPresenter={(page) => void presenterController.start(page)} onExitSlidesMode={() => setSlidesModeEnabled(false)}
      sourceMirrorFeedback={sourceDocumentMirror.feedback}
      sourceMirrorRevealKey={sourceDocumentMirror.revealKey}
      presentedDocumentSelectionBoxes={documentRenderedFeedback.selectionBoxes}
      documentSelectionMappingPending={documentRenderedFeedback.selectionMappingPending}
      documentWhitespaceHint={documentWhitespaceHint}
      whitespaceHintDisplay={activeWhitespaceHintDisplay}
      prefixArea={documentPrefixAreaNode}
      documentFind={documentFind}
      sourceLensDraft={sourceLensDraft}
      sourceLensHistoryRequest={sourceLensHistoryRequest}
      sourceLensPendingFinish={sourceLensPendingFinish}
      sourceLensOwnedToolActive={symbolPaletteController.sourceLensOwned}
      contentPasteSession={contentPasteSession}
      documentLinkEditor={documentLinkEditor}
      locale={locale}
      documentFocusRequest={sourceLensFocusReturnRequest +
        symbolPaletteController.documentFocusRequest + visualSourceTools.documentFocusRequest +
        bibliographyController.documentFocusRequest + imagePasteController.documentFocusRequest +
        documentPrefixArea.documentFocusRequest + sidebarToolNavigation.documentFocusRequest}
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
      onPageFollowLink={handlePreviewPageFollowLink}
      onPageDragStart={handlePreviewPageDragStart}
      onPageDragMove={handlePreviewPageDragMove}
      onPageDragEnd={handlePreviewPageDragEnd}
      onPageDoubleClick={handlePreviewPageDoubleClick}
      onKeyDown={handleDocumentKeyDown}
      onCopy={clipboardController.handleCopyCapture}
      onCut={clipboardController.handleCutCapture}
      onPaste={clipboardController.handlePasteCapture}
      onCompositionStart={documentInputHandlers.handleDocumentCompositionStart}
      onCompositionUpdate={documentInputHandlers.handleDocumentCompositionUpdate}
      onCompositionEnd={documentInputHandlers.handleDocumentCompositionEnd}
      onInput={documentInputHandlers.handleDocumentInputBridgeInput}
      onContextMenu={handleDocumentContextMenu}
      onActivateDocumentSurface={handleActivateDocumentSurface}
      onOpenSourceLens={handleOpenSourceLens}
      selectionContext={documentContextChrome.selectionContext}
      hoverContextTarget={documentContextChrome.hoverTarget}
      onPageHover={documentContextChrome.inspectHover}
      onClearHoverContext={documentContextChrome.clearHover}
      onBlockCommand={documentBlockActions.onCommand}
      onBlockAction={documentBlockActions.onAction}
      onOpenQuickInsert={() => setQuickInsertOpenRequestId((requestId) => requestId + 1)}
      selectedVisualStructure={
        tableEditorController.selectedTableInspection
          ? {
              kind: 'table',
              wholeSelection: isSameSourceRange(
                editorState.selectedSourceRange,
                tableEditorController.selectedTableInspection.range ?? null
              )
            }
          : mermaidEditorController.selectedMermaidInspection
            ? {
                kind: 'mermaid',
                wholeSelection: isSameSourceRange(
                  editorState.selectedSourceRange,
                  mermaidEditorController.selectedMermaidInspection.range ?? null
                )
              }
            : null
      }
      onFormatSelection={executeCurrentSourceCommand}
      onTextColorSelection={executeCurrentTextColor}
      onExpandSelection={selectionLadderController.expand}
      onShrinkSelection={selectionLadderController.shrink}
      onOpenTableEditor={tableEditorController.openSelectedTable}
      onOpenMermaidEditor={mermaidEditorController.open}
      onChangeSourceLensDraft={handleChangeSourceLensDraft}
      onCommitSourceLens={handleCommitSourceLens}
      onCancelSourceLens={handleCancelSourceLens}
      onDismissSourceLens={handleDismissSourceLens}
      onRequestSourceLensFinish={requestSourceLensFinish}
      onSelectContentPasteFormat={clipboardController.selectPasteFormat}
      onDismissContentPaste={() => updateContentPasteSession(null)}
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
        isSourceVisible={workspaceSessionSurfaceKind === 'editor' && shouldShowSplitSurface}
        onRequestOpenItem={handleRequestOpenItem}
        onCreateDraft={handleCreateDraftWorkspace}
        onOpenRecentEntry={handleOpenRecentEntry}
        onDeleteRecentEntry={handleDeleteRecentEntry}
        onRenameRecentEntry={handleRenameRecentEntry}
        onOpenSourceFile={handleOpenWorkspaceSourceFile}
        onSwitchMainFile={handleSwitchWorkspaceMainFile}
        onToggleMainFile={handleToggleWorkspaceMainFile}
        onToggleDocumentFileInvisible={handleToggleDocumentFileInvisible}
        onToggleDocumentFileFocus={handleToggleDocumentFileFocus}
        onCreateWorkspaceEntry={handleCreateWorkspaceEntry}
        onRenameWorkspaceEntry={handleRenameWorkspaceEntry}
        onMoveWorkspaceEntry={handleMoveWorkspaceEntry}
        onImportWorkspaceEntries={handleImportWorkspaceEntries}
        resolveDroppedFilePath={workspacePersistence?.resolveDroppedFilePath}
        onDeleteWorkspaceEntry={handleDeleteWorkspaceEntry}
        onRevealWorkspacePath={handleRevealWorkspacePath}
        onShowWorkspacePathInfo={handleShowWorkspacePathInfo}
        onOpenWorkspacePath={handleOpenWorkspacePath}
        onCopyWorkspaceText={handleCopyWorkspaceText}
        tooling={{
          session: sourceEditorLanguageServiceSession,
          workspace: editorState.workspace,
          document: sourcePaneState.document,
          bibliographyApi: documentIntelligence,
          bibliographyInsertionState: bibliographyController.insertionState,
          onNavigate: sidebarToolNavigation.navigate,
          onInsertCitation: bibliographyController.insertCitation,
          onCopy: handleCopyWorkspaceText
        }}
      />
      {!isWorkspaceTerminalMaximized ? (
        <AppTitlebar
          editorMode={editorState.mode}
          isWorkspaceSidebarCollapsed={isWorkspaceSidebarCollapsed}
          isWorkspaceHistoryAvailable={isWorkspaceHistoryAvailable}
          isSlidesModeEnabled={isSlidesModeEnabled}
          onToggleSlidesMode={() => setSlidesModeEnabled(!isSlidesModeEnabled)}
          onShowWorkspaceHistory={() => setWorkspaceHistoryOpenRequestId((id) => id + 1)}
          onToggleWorkspaceSidebar={toggleWorkspaceSidebar}
          onSwitchMode={handleSwitchProductMode}
        />
      ) : null}
      <div className="editorShell"
        onCopyCapture={clipboardController.handleCopyCapture}
        onCutCapture={clipboardController.handleCutCapture}
        onPasteCapture={(event) => imagePasteController.handlePasteCapture(event) ||
          clipboardController.handlePasteCapture(event)}
      >
        <ConnectedWorkspaceTerminalLayout
          api={workspaceTerminal}
          workspaceRootPath={editorState.workspace.rootPath}
          resolvedTheme={resolvedTheme}
          onOpenChange={setIsWorkspaceTerminalOpen}
          onMaximizedChange={setIsWorkspaceTerminalMaximized}
        >
        <EditorAvailabilityNotices
          compileError={shouldShowCompileNotice ? editorState.compileError : null}
          providerUnavailable={isProviderUnavailable}
        />

        {workspaceSessionSurfaceKind === 'restoring' ? (
          <WorkspaceSessionRestoringSurface />
        ) : workspaceSessionSurfaceKind === 'workspace-empty' ? (
          <WorkspaceNoMainDocumentSurface workspace={browsingWorkspaceRecord} />
        ) : shouldShowSplitSurface ? (
          <SplitSurface
            sourcePane={
              <ConnectedSourcePane
                sourcePaneState={sourcePaneState}
                model={sourcePaneModel}
                diagnosticMarkers={sourceEditorDiagnosticMarkers}
                languageServiceSession={sourceEditorLanguageServiceSession}
                syncedDocument={syncedSourceEditorDocument}
                isActive={editorState.activeEditingSurface === 'source'}
                repository={sourceRepository}
                visualTools={visualSourceTools}
                symbolPalette={symbolPaletteController}
                onActivate={handleActivateSourceSurface}
                onHistory={(direction) => editorHistoryCommandRef.current(direction)}
                onSelectSourceRange={handleSourceSelection}
              />
            }
            documentPane={documentPane}
          />
        ) : (
          documentPane
        )}
        </ConnectedWorkspaceTerminalLayout>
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
      <ConnectedContentImportTool
        api={contentImportApi}
        documentIntelligence={documentIntelligence}
        workspacePersistence={workspacePersistence}
        locale={locale}
        mathConversionMode={mathConversionMode}
        onMathConversionModeChange={setMathConversionMode}
        state={editorState}
        sourceCommands={documentSourceCommandsRef.current}
        hasSourceLens={Boolean(sourceLensDraft)}
      />
      <ConnectedEditorToolsRuntime
        api={editorTools}
        session={sourceEditorLanguageServiceSession}
        workspace={editorState.workspace}
        document={sourcePaneState.document}
        compileStatus={tinymistCompileStatus}
        onCopy={handleCopyWorkspaceText}
      />
      <VisualSourceToolModals tools={visualSourceTools} />
      <QuickInsertRuntime
        api={editorTools}
        openRequestId={quickInsertOpenRequestId}
        visualTools={visualSourceTools}
        symbolPalette={symbolPaletteController}
        sourceLensOwned={Boolean(sourceLensDraft)}
        activeSurface={editorState.activeEditingSurface}
        onInsertMarkup={insertMarkup}
      />
      <ConnectedWorkspaceHistoryRuntime
        api={workspaceHistory}
        state={editorState}
        stateRef={editorStateRef}
        setState={setEditorState}
        repository={sourceRepository}
        available={isWorkspaceHistoryAvailable}
        openRequestId={workspaceHistoryOpenRequestId}
        sourceLensActive={Boolean(sourceLensDraft)}
      />
      {symbolPalette ? (
        <SymbolPalettePopover
          isOpen={symbolPaletteController.isOpen}
          anchorRect={symbolPaletteController.anchorRect}
          sourceLensOwned={symbolPaletteController.sourceLensOwned}
          loadSymbols={symbolPaletteController.loadSymbols}
          onClose={symbolPaletteController.close}
          onInsert={symbolPaletteController.insertSymbol}
        />
      ) : null}
      <QuickExportNotice notice={exportController.quickExportNotice} />
      <ImagePasteNotice notice={imagePasteController.notice} />
      <WorkspaceSaveNotice
        issue={workspaceSaveIssue}
        message={workspaceSaveIssueMessage}
        saveAsLabel={t('menu.saveAs')}
        onSaveAs={() => void handleSaveWorkspaceAs()}
      />
      <PresenterSpeakerView controller={presenterController} />
    </main>
  )

  function handleDocumentKeyDown(event: KeyboardEvent<HTMLElement>): void {
    routeDocumentKeyboardEvent(event, {
      hasSourceSelection: Boolean(sourceSelection),
      hasExpandedSourceSelection: Boolean(
        sourceSelection && sourceSelection.start !== sourceSelection.end
      ),
      hasDocumentTextSelection:
        editorState.documentSelectionAnchorOffset !== null &&
        editorState.documentSelectionFocusOffset !== null,
      hasSourceLens: Boolean(sourceLensDraftRef.current),
      canOpenSourceLens,
      shouldOpenSelectionLensOnEnter: shouldOpenDocumentSelectionLensOnEnter(editorState),
      history: (direction) => editorHistoryCommandRef.current(direction),
      sourceCommands: {
        execute: executeCurrentSourceCommand,
        insertLineBelow: () => documentSourceCommandsRef.current?.insertLineBelow(),
        insertSoftLineBreak: () => documentSourceCommandsRef.current?.insertText('\n'),
        insertText: documentPlannedInput.insertText,
        isProgressiveInputActive: documentPlannedInput.isProgressiveInputActive,
        deleteProgressiveInputBackward: documentPlannedInput.deleteProgressiveInputBackward
      },
      targetResolution: {
        resolveDocumentTargetMove,
        resolveDocumentSelectionMove,
        resolveDocumentDeletion,
        toggleDocumentInlineStyle,
        resolveLabelAttachTrigger
      },
      sourceLens: {
        cancel: handleCancelSourceLens,
        openPendingTrigger: openPendingAnchoredSourceLensTrigger,
        openLabelTrigger: openLabelTriggerSourceLens,
        openDocumentTarget: openDocumentTargetSourceLensDraft,
        openSelection: handleOpenSourceLens
      },
      expandSelection: selectionLadderController.expand,
      shrinkSelection: selectionLadderController.shrink
    })
  }

  function handleActivateDocumentSurface(): void {
    documentPrefixArea.activateDocument()
  }

  function handleDocumentContextMenu(): void {
    openDocumentContextMenu({
      commands: window.tylina?.editorCommands,
      state: editorStateRef.current,
      hasDocumentIntelligence: Boolean(documentIntelligence),
      hasSourceLens: Boolean(sourceLensDraftRef.current),
      sourceCommands: {
        cut: () => documentSourceCommandsRef.current!.cut(),
        paste: (command) => clipboardController.paste(command)
      }
    })
  }

  function handleActivateSourceSurface(): void {
    setEditorState((currentState) => activateSourceEditingSurface(currentState))
  }

  function handleSwitchProductMode(mode: Mode): void {
    setEditorState((currentState) => setEditorMode(currentState, mode))
  }

  function handleSourceSelection(
    filePath: string,
    source: string,
    selection: SourceSelection
  ): void {
    sourceDocumentMirror.recordSourceSelection(filePath, source, selection)
    symbolPaletteController.recordSourceSelection(filePath, selection)
    recordVisualSourceToolSelection(visualSourceTools, filePath, selection)
    bibliographyController.recordSourceSelection(filePath, selection)
    setEditorState((currentState) =>
      selectSourceEditorRange(currentState, filePath, source, selection)
    )
  }
}
