import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react'
import type { InsertImageCommand } from '../../shared/editor-commands'
import {
  TYLINA_RENDERED_EVENT,
  activateSourceEditingSurface,
  applySelectedRenderedSelectionBoxes,
  applySelectedSourceRange,
  canAcceptDocumentInput,
  createDocumentWhitespaceHint,
  isDocumentBlankLineInsertionPoint,
  createSourcePaneState,
  setEditorMode,
  type DocumentArrowDirection,
  type EditorState
} from './editor/state'
import { useDocumentInputHandlers } from './document/use-document-input-handlers'
import { useDocumentPlannedInput } from './document/use-document-planned-input'
import { useDocumentPageInteractions } from './document/page-interactions'
import { useDocumentContextChrome } from './document/use-document-context-chrome'
import { useDocumentFunctionArgumentEditor } from './document/use-document-function-argument-editor'
import { useDocumentBlockActions } from './document/use-document-block-actions'
import { useDocumentLinkEditor } from './document/use-document-link-editor'
import { useDocumentTargetResolution } from './document/use-document-target-resolution'
import { useDocumentCompileQueue } from './document/use-document-compile-queue'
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
import { WorkspaceSidebar, type WorkspaceSidebarFileRevealRequest } from './workspace/sidebar-ui'
import { useWorkspaceSidebarModel } from './workspace/use-sidebar-model'
import { createActiveWorkspaceTitle } from './workspace/current-entry'
import { useHelpDocumentOpen, useWorkspaceSession } from './workspace/session-hooks'
import { resolveWorkspaceSessionSurfaceKind, WorkspaceSessionRestoringSurface } from './workspace/session-surface'
import { WorkspaceNoMainDocumentSurface, type ActiveWhitespaceHintDisplay } from './document/preview-pane'
import { DocumentPane } from './document/document-pane'
import { DocumentChromeSurface } from './app/chrome'
import { EditorAvailabilityNotices } from './app/editor-availability-notices'
import { useWhitespaceHintDisplay } from './app/whitespace-hints'
import { useDocumentBlockControlMode } from './app/document-block-controls'
import { useDocumentEnterBehavior } from './app/document-enter-behavior'
import { useSmoothCaretAnimation } from './app/smooth-caret-animation'
import { useExternalEditAnimationMode } from './app/external-edit-animation'
import { useAppEditorRuntime, useAppSourceCommandActions, useQuickInsertRequest } from './app/use-app-editor-runtime'
import { useMathConversionPreference } from './app/math-conversion'
import { EditorSourceRuntime } from './editor/source-repository/editor-source-runtime'
import { useColorTheme } from './app/color-theme'
import { useI18n } from './app/locale'
import { useWorkspaceSidebarToolNavigation } from './workspace/use-sidebar-tool-navigation'
import { useInitialCompileFailureSplit } from './workspace/use-initial-compile-failure-split'
import { useWorkspaceViewCommands } from './workspace/use-workspace-view-commands'
import { useWorkspaceFileMenu } from './workspace/use-workspace-file-menu'
import { useApplicationLifecycle } from './workspace/use-application-lifecycle'
import { useWindowEditorEffects } from './app/use-window-editor-effects'
import { WorkspaceSaveNotice } from './workspace/save-notice'
import { createWorkspaceSaveIssueMessage } from './workspace/save-issue-message'
import { ConnectedDocumentPreambleArea } from './document/preamble-area/runtime'
import { useDocumentPreambleAppSession } from './document/preamble-area/use-app-session'
import { moveFindInActiveMonacoEditor, showFindInActiveMonacoEditor } from './source-editor/monaco/active-editor-command'
import { ConnectedWorkspaceHistoryRuntime } from './history/connected-runtime'
import { isWorkspaceHistoryAvailable as resolveWorkspaceHistoryAvailability } from './history/model'
import { useWorkspaceHistoryRequests } from './history/use-requests'
import { ConnectedEditorToolsRuntime } from './app/editor-tools-runtime'
import { useVisualSourceTools, VisualSourceToolModals } from './editor-tools/visual-source-tools'
import { useBibliographyController } from './bibliography/use-controller'
import { useDocumentRenderedFeedbackMapping, useSourceDocumentMirrorFeedback } from './document/use-rendered-source-feedback'
import { useDocumentResolvedTarget } from './document/use-document-resolved-target'
import { useImagePasteController } from './images/use-image-paste-controller'
import { ImagePasteNotice } from './images/notice'
import { usePresenterController } from './presenter/use-presenter-controller'
import { PresenterSpeakerView } from './presenter/speaker-view'
import { hasPresenterPages } from './presenter/model'
import { useAppEditorRouting } from './app/use-app-editor-routing'
import { useInsertMarkupAction } from './app/insert-markup'
import { createEditorClipboardController } from './clipboard/controller'
import { ConnectedContentImportTool } from './content-import/runtime'
import { useClipboardSessions } from './clipboard/use-clipboard-sessions'
import { ConnectedQuickInsertRuntime } from './quick-insert/connected-runtime'
import { useDocumentFind } from './document/find/use-document-find'
import { useExternalEditTransition } from './workspace/use-external-edit-transition'
import { EditorInteractionShell } from './workspace/editor-interaction-shell'
import { createSelectedVisualStructure } from './document/selected-visual-structure'
import { useWorkspaceAgentSelectionBridge } from './workspace-agent/selection-context'
import { useWorkspaceAgentAppContext } from './workspace-agent/use-app-context'
import { useWorkspaceAgentMcpControl } from './workspace-agent/use-mcp-control'
import { AppSettingsSurface } from './settings/surface'
import { createAppHostServices } from './app/host-services'
import { createAppWorkspaceSidebarTooling } from './app/workspace-sidebar-tooling'
import { useEditorHistoryCommand } from './app/use-editor-history-command'
import { useSlidesWorkspace } from './document/slides-workspace'
import { useOutlineSidebarViewPreference } from './workspace/outline-view-preference'
import {
  SlidesModeSuggestionNotice,
  useSlidesModeSuggestion
} from './workspace/slides-mode-suggestion'
export function App({ initialEditorState, editorSourceRuntime }: { initialEditorState: EditorState; editorSourceRuntime: EditorSourceRuntime }): JSX.Element {
  const {
    applicationUpdate, documentIntelligence, sourceEditorLanguageService, editorSettings,
    workspacePersistence, workspaceHistory, templateGallery, exportApi,
    symbolPalette, editorTools, workspaceTerminal, workspaceAgent,
    applicationMenu, applicationLifecycle, presenterApi, contentImportApi, helpDocuments, editorCommands
  } = createAppHostServices(window.tylina)
  const { preference: colorThemePreference, resolvedTheme } = useColorTheme(editorSettings)
  const { preference: localePreference, locale, t } = useI18n()
  const {
    editorState, setEditorState, editorStateRef, editorSourceRuntimeRef,
    documentSourceCommandsRef, replaceEditorState
  } = useAppEditorRuntime({ initialEditorState, editorSourceRuntime })
  const { quickInsertOpenRequest, requestQuickInsert } = useQuickInsertRequest()
  const { executeCurrentSourceCommand, executeCurrentTextColor } =
    useAppSourceCommandActions({
      documentIntelligence,
      editorStateRef,
      editorSourceRuntimeRef,
      documentSourceCommandsRef
    })
  const resolveDocumentTargetMoveRef = useRef<SourceLensExitTargetResolver | null>(null)
  const toggleDocumentPreambleAreaRef = useRef<() => void>(() => undefined)
  const documentTargetSourceSurfaceResolverRef = useRef<SourceEditSurfaceResolver | null>(null)
  const workspaceView = useWorkspaceViewCommands({ applicationMenu, setEditorState })
  const {
    isWorkspaceSidebarCollapsed,
    nodesOpenRequestId,
    isSlidesModeEnabled, setSlidesModeEnabled, setWorkspaceSidebarCollapsed,
    openSplitViewForRecovery, showNodes,
    toggleSlidesMode, toggleWorkspaceSidebar
  } = workspaceView
  const outlineSidebarView = useOutlineSidebarViewPreference(isSlidesModeEnabled)
  const whitespaceHintDisplay = useWhitespaceHintDisplay(editorSettings)
  const documentBlockControlMode = useDocumentBlockControlMode(editorSettings)
  const documentEnterBehavior = useDocumentEnterBehavior(editorSettings)
  const smoothCaretAnimationEnabled = useSmoothCaretAnimation(editorSettings)
  const externalEditAnimationMode = useExternalEditAnimationMode(editorSettings)
  const { mode: mathConversionMode, setMode: setMathConversionMode } = useMathConversionPreference(editorSettings)
  const [isTemplateGalleryOpen, setIsTemplateGalleryOpen] = useState(false)
  const [isWorkspaceTerminalMaximized, setIsWorkspaceTerminalMaximized] = useState(false)
  const [isWorkspaceTerminalOpen, setIsWorkspaceTerminalOpen] = useState(false)
  const [isWorkspaceAgentOpen, setIsWorkspaceAgentOpen] = useState(false)
  const [workspaceFileRevealRequest, setWorkspaceFileRevealRequest] =
    useState<WorkspaceSidebarFileRevealRequest | null>(null)
  const workspaceFileRevealRequestIdRef = useRef(0)
  const [templateGalleryInitialSelectedSpec, setTemplateGalleryInitialSelectedSpec] = useState<string | null>(null)
  const externalEditTransition = useExternalEditTransition({ provider: documentIntelligence, mode: externalEditAnimationMode, editorState, editorStateRef, setEditorState, replaceEditorState })
  const {
    workspaceRecentEntries,
    browsingWorkspaceRecord,
    activeRecentEntryKind,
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
    handleUseExternalConflictVersion,
    handleKeepCurrentConflictVersion,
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
    handleCopyWorkspacePath,
    handleCopyWorkspaceText
  } = useWorkspaceSession({
    workspacePersistence,
    editorState,
    editorStateRef,
    setEditorState,
    replaceEditorState,
    isWorkspaceSidebarCollapsed,
    onLoadSidebarCollapsed: setWorkspaceSidebarCollapsed,
    hasDocumentIntelligence: Boolean(documentIntelligence),
    applyExternalEditorRefresh: externalEditTransition.applyExternalRefresh,
    finishExternalEditTransition: externalEditTransition.finish
  })
  useApplicationLifecycle({
    api: applicationLifecycle,
    ready: hasLoadedWorkspaceSession,
    prepareClose: prepareApplicationClose,
    openTypstPath: handleOpenTypstPath
  })
  const isBrowsingWorkspaceWithoutMain = browsingWorkspaceRecord?.mainFilePath === null
  const workspaceSourceSnapshot = editorSourceRuntimeRef.current.repository.getSnapshot()
  const slidesModeSuggestion = useSlidesModeSuggestion({
    compileStatus: editorState.compileStatus,
    eligible: hasLoadedWorkspaceSession && !isBrowsingWorkspaceWithoutMain,
    isSlidesModeEnabled,
    onEnable: () => setSlidesModeEnabled(true),
    pages: editorState.preview.snapshot.pages,
    sessionKey: `${workspaceSourceSnapshot.id}\u0000${editorState.workspace.mainFilePath}`
  })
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
  const workspaceHistoryRequests = useWorkspaceHistoryRequests({
    api: workspaceHistory, available: isWorkspaceHistoryAvailable, stateRef: editorStateRef,
    sourceRevision: editorState.workspace.sourceRevision, stable: editorState.externalEditTransition === null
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
  useHelpDocumentOpen(helpDocuments, hasLoadedWorkspaceSession, applyPersistedWorkspaceOpenResult)
  const workspaceSessionSurfaceKind = resolveWorkspaceSessionSurfaceKind({
    hasLoadedWorkspaceSession,
    isBrowsingWorkspaceWithoutMain
  })
  const isProviderUnavailable = !documentIntelligence
  const workspaceAgentSelection = useWorkspaceAgentSelectionBridge({
    workspace: editorState.workspace,
    selectedSourceRange: editorState.selectedSourceRange
  })
  const { sourceSelection, selectedSourceText: selectedWorkspaceSourceText } =
    workspaceAgentSelection
  const isDocumentEditingSurfaceActive =
    (editorState.mode === 'document' || editorState.mode === 'split') &&
    editorState.activeEditingSurface === 'document'
  const canUseDocumentIntelligence =
    Boolean(documentIntelligence) && editorState.preview.kind === 'typst'
  const canHandleDocumentKeys =
    isDocumentEditingSurfaceActive &&
    canUseDocumentIntelligence &&
    !externalEditTransition.active
  const {
    sourceLensDraft,
    sourceLensDraftRef,
    documentSelectionActivationPending,
    documentSelectionActivationRequestRef,
    sourceLensFocusReturnRequest,
    sourceLensHistoryRequest,
    sourceLensPendingFinish,
    pendingAnchoredSourceLensTriggerRef,
    sourceLensLanguageContext,
    canCommitSourceLensDraft,
    openSourceLensDraft,
    openPendingAnchoredSourceLensTrigger, insertQueuedSourceLensText, queuePendingSourceLensAction, handlePendingSourceLensKey, readPendingSourceLensSelection, cutPendingSourceLensSelection,
    openLabelTriggerSourceLens,
    openDocumentTargetSourceLensDraft,
    requestDocumentSelectionActivation,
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
    resolveDocumentTargetMoveRef,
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
  const sourceLensLanguageContextRef = useRef(sourceLensLanguageContext)
  sourceLensLanguageContextRef.current = sourceLensLanguageContext
  const sourceLensOwnsDocumentInput = Boolean(sourceLensDraft) || documentSelectionActivationPending
  const canEditDocument = canAcceptDocumentInput({
    state: editorState,
    hasDocumentIntelligence: Boolean(documentIntelligence),
    hasCanonicalSelection: Boolean(sourceSelection)
  }) && !externalEditTransition.active && !sourceLensOwnsDocumentInput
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
    contentPasteSession, contentPasteSessionRef, updateContentPasteSession,
    documentCopySession, documentCopySessionRef, updateDocumentCopySession
  } = useClipboardSessions({
    state: editorState,
    hasSourceLens: Boolean(sourceLensDraft)
  })
  const insertImageCommandRef = useRef<(command: InsertImageCommand) => void>(() => {})
  const documentPlannedInput = useDocumentPlannedInput({
    documentIntelligence,
    editorStateRef,
    sourceCommands: documentSourceCommandsRef.current,
    openInputSourceLens(draft, text) {
      openSourceLensDraft(draft)
      return insertQueuedSourceLensText(text)
    }
  })
  const { resolvedDocumentTargetRef, noteResolvedDocumentTarget } =
    useDocumentResolvedTarget({
      editorStateRef, setEditorState,
      noteDocumentTarget: documentPlannedInput.noteDocumentTarget
    })
  const activeWhitespaceHintDisplay: ActiveWhitespaceHintDisplay | null = whitespaceHintDisplay === 'off' ? null : whitespaceHintDisplay
  const documentWhitespaceHint = createDocumentWhitespaceHint(editorState)
  const documentBlankLineInsertionActive = isDocumentBlankLineInsertionPoint(editorState)
  const quickInsertDefaultInvocation =
    documentBlankLineInsertionActive ? 'blank-line' : 'general'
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
    controller: documentPreambleArea,
    languageContext: preambleLanguageContext
  } = useDocumentPreambleAppSession({
    api: documentIntelligence,
    repository: sourceRepository,
    state: editorState,
    stateRef: editorStateRef,
    setState: setEditorState,
    hasLoadedWorkspaceSession,
    isBrowsingWorkspaceWithoutMain,
    hasActiveSourceLens: Boolean(sourceLensDraft)
  })
  const {
    diagnosticMarkers: sourceEditorDiagnosticMarkers,
    compileStatus: tinymistCompileStatus,
    session: sourceEditorLanguageServiceSession,
    syncedDocument: syncedSourceEditorDocument
  } = useSourceEditorLanguageServiceSession({
    api: sourceEditorLanguageService,
    editorState,
    transientSourceLanguageContext:
      sourceLensLanguageContext ?? preambleLanguageContext,
    sourcePaneState,
    isWorkspaceSessionReady: hasLoadedWorkspaceSession,
    isBrowsingWorkspaceWithoutMain
  })
  const isSourceLensLanguageServiceDocumentSynced = Boolean(
    sourceLensLanguageContext &&
      syncedSourceEditorDocument?.uri === sourceLensLanguageContext.document.uri &&
      syncedSourceEditorDocument.version === sourceLensLanguageContext.document.version
  )
  toggleDocumentPreambleAreaRef.current = documentPreambleArea.toggle
  documentTargetSourceSurfaceResolverRef.current = documentPreambleArea.openForSourceEdit
  const imagePasteController = useImagePasteController({
    workspacePersistence,
    languageServiceSession: sourceEditorLanguageServiceSession,
    hasActiveSourceLens: Boolean(sourceLensDraft),
    editorStateRef,
    setEditorState,
    sourceRepository: () => editorSourceRuntimeRef.current!.repository,
    restorePreambleFocus: documentPreambleArea.requestFocus,
    t
  })
  insertImageCommandRef.current = imagePasteController.insertImage
  const symbolPaletteController = useSymbolPaletteController({
    api: symbolPalette,
    hasActiveSourceLens: Boolean(sourceLensDraft),
    transientSourceLanguageContext:
      sourceLensLanguageContext ?? preambleLanguageContext,
    languageServiceSession: sourceEditorLanguageServiceSession,
    editorStateRef,
    setEditorState,
    sourceRepository: () => editorSourceRuntimeRef.current!.repository,
    documentIntelligence
  })
  const {
    renderedPositionPreferenceRef, handlePreviewPageDragStart, handlePreviewPageDragMove,
    handlePreviewPageDragEnd, handlePreviewPageDragCancel, handlePreviewPageDoubleClick,
    isDocumentDragSelectionActive, handlePreviewPagePoint, handlePreviewPageFollowLink
  } = useDocumentPageInteractions({
    documentIntelligence,
    editorStateRef,
    setEditorState,
    sourceLensDraftRef,
    onDocumentTargetResolved: noteResolvedDocumentTarget,
    onRequestDocumentSelectionActivation: requestDocumentSelectionActivation
  })
  const presentedDocumentFeedbackRef = useRef<{
    positions: EditorState['selectedRenderedPositions']
    selectionBoxes: EditorState['selectedRenderedSelectionBoxes']
  }>({
    positions: editorState.selectedRenderedPositions,
    selectionBoxes: editorState.selectedRenderedSelectionBoxes
  })
  const visualSourceTools = useVisualSourceTools({
    showApi: editorTools,
    documentIntelligence,
    mathConversionMode,
    onMathConversionModeChange: setMathConversionMode,
    editorState,
    hasActiveSourceLens: Boolean(sourceLensDraft),
    selectionInspectionSuspended: isDocumentDragSelectionActive,
    editorStateRef,
    setEditorState,
    sourceRepository: () => editorSourceRuntimeRef.current!.repository,
    restorePreambleFocus: documentPreambleArea.requestFocus
  })
  const {
    quiver: quiverController,
    math: mathEditorController,
    table: tableEditorController,
    mermaid: mermaidEditorController,
    documentSetup: documentSetupController
  } = visualSourceTools
  const handleEditorHistory = useEditorHistoryCommand({
    tableEditor: tableEditorController, sourceLensDraftRef,
    requestSourceLensHistory, editorStateRef, editorSourceRuntimeRef
  })
  const bibliographyController = useBibliographyController({
    api: documentIntelligence,
    hasActiveSourceLens: Boolean(sourceLensDraft),
    editorStateRef,
    setEditorState,
    sourceRepository: () => editorSourceRuntimeRef.current!.repository,
    restorePreambleFocus: documentPreambleArea.requestFocus
  })
  const sidebarToolNavigation = useWorkspaceSidebarToolNavigation({
    documentIntelligence, editorState, editorStateRef, setEditorState,
    hasActiveSourceLens: () => Boolean(sourceLensDraftRef.current),
    sourceRepository: () => editorSourceRuntimeRef.current!.repository,
    requestQuickInsert,
    openSourceEditSurface: documentPreambleArea.openForSourceEdit,
    openSourceLensDraft
  })
  const workspaceSidebarTooling = createAppWorkspaceSidebarTooling({
    session: sourceEditorLanguageServiceSession,
    workspace: editorState.workspace,
    document: sourcePaneState.document,
    documentIntelligence,
    bibliography: bibliographyController,
    navigation: sidebarToolNavigation,
    sourceLens: {
      draft: sourceLensDraft,
      change: handleChangeSourceLensDraft,
      finish: requestSourceLensFinish,
      cancel: handleCancelSourceLens
    },
    copyText: handleCopyWorkspaceText
  })
  const exportController = useExportController({
    api: exportApi,
    session: sourceEditorLanguageServiceSession,
    workspace: editorState.workspace,
    canExport: !isBrowsingWorkspaceWithoutMain && editorState.preview.kind === 'typst'
  })
  useWorkspaceAgentMcpControl({
    api: workspaceAgent,
    activeWorkspace: {
      rootPath: browsingWorkspaceRecord?.rootPath ?? editorState.workspace.rootPath,
      mainFilePath:
        browsingWorkspaceRecord
          ? browsingWorkspaceRecord.mainFilePath
          : editorState.workspace.mainFilePath
    },
    editorStateRef,
    switchMainFile: handleSwitchWorkspaceMainFile,
    exportApi,
    languageServiceSession: sourceEditorLanguageServiceSession
  })
  const hasTransientPresenterEditor = useCallback(() => {
    const repository = editorSourceRuntimeRef.current!.repository
    return Boolean(
      sourceLensDraftRef.current ||
      editorStateRef.current.documentNodeDragPreview ||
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
  const isPresenterAvailable = Boolean(presenterApi && editorState.preview.kind === 'typst' && hasPresenterPages(editorState.preview.svgPages))
  const sourceDocumentMirror = useSourceDocumentMirrorFeedback({
    documentIntelligence,
    editorState
  })
  const externalEditPageFocus =
    externalEditTransition.revealKey &&
    externalEditTransition.focusPageIndex !== null
      ? {
          key: externalEditTransition.revealKey,
          pageIndex: externalEditTransition.focusPageIndex
        }
      : null
  const slidesWorkspace = useSlidesWorkspace({
    enabled: isSlidesModeEnabled || outlineSidebarView.view === 'thumbnails',
    navigationEnabled: isSlidesModeEnabled,
    documentIntelligence,
    externalEditPageFocus,
    feedbackPageIndex:
      sourceLensDraft?.anchorBoxes[0]?.pageIndex ??
      sourceDocumentMirror.feedback.positions[0]?.pageIndex ??
      sourceDocumentMirror.feedback.selectionBoxes[0]?.pageIndex ??
      editorState.selectedRenderedPositions[0]?.pageIndex ??
      editorState.selectedRenderedSelectionBoxes[0]?.pageIndex ??
      null,
    languageServiceSession: sourceEditorLanguageServiceSession,
    sourceCommands: documentSourceCommandsRef.current,
    state: editorState
  })
  const {
    model: workspaceSidebarModel,
    resolveFileSearchContent
  } = useWorkspaceSidebarModel({
    hasLoadedWorkspaceSession,
    workspace: editorState.workspace,
    browsingWorkspace: browsingWorkspaceRecord,
    activeFilePath: browsingWorkspaceRecord
      ? browsingWorkspaceRecord.activeSourceFilePath ?? undefined
      : sourcePaneState.filePath,
    recentEntries: workspaceRecentEntries,
    workspaceFolderPaths,
    isCollapsed: isWorkspaceSidebarCollapsed,
    locale,
    documentFileNavigationPolicy: editorState.documentFileNavigationPolicy,
    activeRecentEntryKind,
    activeWorkspaceHasUnsavedChanges: hasUnsavedChanges
  })
  const workspaceAgentContext = useWorkspaceAgentAppContext({
    workspaces: workspaceSidebarModel.workspaces,
    selectionContext: workspaceAgentSelection.automaticContext,
    semanticNodeContext: sidebarToolNavigation.semanticNodeContext
  })
  const handleLocateWorkspaceEntry = useCallback((path: string): void => {
    workspaceFileRevealRequestIdRef.current += 1
    setWorkspaceSidebarCollapsed(false)
    setWorkspaceFileRevealRequest({
      id: workspaceFileRevealRequestIdRef.current,
      path
    })
  }, [setWorkspaceSidebarCollapsed])
  const shouldShowSplitSurface = editorState.mode === 'split' || editorState.mode === 'source'
  useEffect(() => {
    applicationMenu?.updateDisplayState({
      splitView: shouldShowSplitSurface,
      slidesMode: isSlidesModeEnabled,
      sidebarVisible: !isWorkspaceSidebarCollapsed,
      agentVisible: isWorkspaceAgentOpen, terminalVisible: isWorkspaceTerminalOpen
    })
  }, [
    applicationMenu,
    isWorkspaceSidebarCollapsed,
    isSlidesModeEnabled,
    isWorkspaceAgentOpen, isWorkspaceTerminalOpen,
    shouldShowSplitSurface
  ])
  const activeWorkspaceTitle = hasLoadedWorkspaceSession
    ? createActiveWorkspaceTitle({
        recentEntries: workspaceRecentEntries,
        identity: {
          kind: activeRecentEntryKind,
          rootPath: browsingWorkspaceRecord?.rootPath ?? editorState.workspace.rootPath,
          mainFilePath:
            browsingWorkspaceRecord?.mainFilePath ?? editorState.workspace.mainFilePath
        },
        locale
      })
    : 'Tylina'
  const workspaceSaveIssueMessage = createWorkspaceSaveIssueMessage({
    issue: workspaceSaveIssue,
    fallbackName: activeWorkspaceTitle,
    translate: t
  })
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
  } = useDocumentCompileQueue({
    documentIntelligence,
    editorState,
    editorStateRef,
    resolveDocumentTargetMoveRef,
    setEditorState,
    hasLoadedWorkspaceSession,
    isBrowsingWorkspaceWithoutMain,
    onCompileSettled: externalEditTransition.handleCompileSettled
  })
  const documentContextChrome = useDocumentContextChrome({
    api: documentIntelligence, state: editorState, stateRef: editorStateRef, mode: documentBlockControlMode,
    selectionInspectionSuspension: isDocumentDragSelectionActive ? 'drag' :
      sourceLensDraft?.presentation === 'inline-function-argument' ? 'inline-edit' : null
  })
  const functionArgumentEditor = useDocumentFunctionArgumentEditor({
    api: documentIntelligence, editorStateRef, documentCommandsRef: documentSourceCommandsRef, openSourceLensDraft, requestSourceLensFinish
  })
  const documentLinkEditor = useDocumentLinkEditor({
    api: documentIntelligence, state: editorState, stateRef: editorStateRef, repository: editorSourceRuntimeRef.current!.repository, documentCommands: documentSourceCommandsRef.current!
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
    duplicateNodeBelow: sidebarToolNavigation.documentNodes.duplicateNodeBelow,
    requestQuickInsert
  })
  const documentTargetResolution = useDocumentTargetResolution({
    documentIntelligence,
    editorStateRef,
    setEditorState,
    renderedPositionPreferenceRef,
    presentedDocumentFeedbackRef,
    sourceCommands: documentSourceCommandsRef.current,
    hasSourceLens: () => Boolean(sourceLensDraftRef.current ||
      documentSelectionActivationRequestRef.current ||
      pendingAnchoredSourceLensTriggerRef.current),
    openSourceLensDraft,
    openDocumentPreambleForBoundaryMove: documentPreambleArea.openForDocumentBoundaryMove,
    openDocumentPreambleForMove: documentPreambleArea.openForDocumentMove,
    onDocumentTargetResolved: noteResolvedDocumentTarget
  })
  const {
    resolveDocumentTargetMove,
    resolveDocumentSelectionMove,
    resolveDocumentDeletion,
    toggleDocumentInlineStyle,
    resolveLabelAttachTrigger
  } = documentTargetResolution
  resolveDocumentTargetMoveRef.current = resolveDocumentTargetMove
  const clipboardController = createEditorClipboardController({
    editorState: () => editorStateRef.current,
    sourceCommands: documentSourceCommandsRef.current,
    hasActiveSourceLens: () => Boolean(sourceLensDraftRef.current),
    documentIntelligence,
    workspacePersistence, sourceRepository: () => editorSourceRuntimeRef.current.repository,
    sourceLensLanguageContext: () => sourceLensLanguageContextRef.current,
    mathConversionMode: () => mathConversionMode,
    pasteSession: () => contentPasteSessionRef.current,
    onPasteSessionChange: updateContentPasteSession,
    copySession: () => documentCopySessionRef.current,
    onCopySessionChange: updateDocumentCopySession,
    insertSourceLensText: insertQueuedSourceLensText, queuePendingSourceLensAction, readPendingSourceLensSelection, cutPendingSourceLensSelection,
    cutDocumentSelection: () => {
      resolveDocumentDeletion('delete')
      return true
    },
    isInlineRawInputActive: documentPlannedInput.isInlineRawInputActive,
    pasteInlineRawText: (text) => Boolean(documentPlannedInput.pasteText(text)),
    scheduleDocumentAction: documentTargetResolution.runAfterPendingDocumentCommands
  })
  const insertMarkup = useInsertMarkupAction({
    editorStateRef, sourceLensDraftRef, documentSourceCommandsRef
  })
  useWindowEditorEffects({
    activeWorkspaceTitle, editorState, templateGallery, setTemplateGalleryInitialSelectedSpec, setIsTemplateGalleryOpen
  })
  const documentRenderedFeedback = useDocumentRenderedFeedbackMapping({
    documentIntelligence,
    editorState,
    editorStateRef,
    setEditorState,
    renderedPositionPreferenceRef,
    resolvedDocumentTargetRef,
    onDocumentFeedbackTarget: (currentState, target) => {
      noteResolvedDocumentTarget(target)
      return handleDocumentFeedbackTarget(currentState, target)
    }
  })
  presentedDocumentFeedbackRef.current = {
    positions: documentRenderedFeedback.positions,
    selectionBoxes: documentRenderedFeedback.selectionBoxes
  }
  const {
    handleDocumentContextMenu,
    handleDocumentKeyDown,
    handleSourceSelection,
    selectionLadderController
  } = useAppEditorRouting({
    commands: editorCommands,
    documentIntelligence, editorState, editorStateRef, setEditorState,
    sourceSelection,
    documentEnterBehavior,
    sourceLens: {
      active: () => Boolean(sourceLensDraftRef.current ||
        documentSelectionActivationRequestRef.current ||
        pendingAnchoredSourceLensTriggerRef.current),
      cancel: handleCancelSourceLens, handlePendingKey: handlePendingSourceLensKey,
      openPendingTrigger: openPendingAnchoredSourceLensTrigger,
      insertQueuedText: insertQueuedSourceLensText,
      openLabelTrigger: openLabelTriggerSourceLens,
      openDocumentTarget: openDocumentTargetSourceLensDraft,
      openSelection: () => {
        requestDocumentSelectionActivation(editorStateRef.current.selectedSourceRange)
      }
    },
    sourceCommands: documentSourceCommandsRef.current,
    documentPlannedInput, targetResolution: documentTargetResolution,
    clipboardController, sourceDocumentMirror, symbolPaletteController,
    visualSourceTools, bibliographyController,
    onHistory: handleEditorHistory,
    onExecuteSourceCommand: executeCurrentSourceCommand,
    onInsertMarkup: insertMarkup,
    onInsertImage: (command) => insertImageCommandRef.current(command),
    onTogglePreambleArea: () => toggleDocumentPreambleAreaRef.current()
  })
  const documentInputHandlers = useDocumentInputHandlers({
    sourceSelection,
    sourceCommands: documentSourceCommandsRef.current,
    onDocumentKeyDown: handleDocumentKeyDown,
    insertText: documentPlannedInput.insertText,
    commitComposition: documentPlannedInput.commitComposition,
    insertSourceLensText: insertQueuedSourceLensText,
    scheduleDocumentInput: documentTargetResolution.runAfterPendingDocumentCommands,
    pendingAnchoredSourceLensTriggerRef,
    isDocumentInputBlocked: () => Boolean(documentSelectionActivationRequestRef.current ||
      (sourceLensDraftRef.current && !sourceLensDraftRef.current.triggerKind))
  })
  const renderDocumentChromeSurface = (surface: JSX.Element): JSX.Element => (
    <DocumentChromeSurface
      chromeEnabled={!isWorkspaceTerminalMaximized}
      editorMode={editorState.mode}
      isWorkspaceSidebarCollapsed={isWorkspaceSidebarCollapsed}
      isWorkspaceHistoryAvailable={isWorkspaceHistoryAvailable}
      isSlidesModeEnabled={isSlidesModeEnabled}
      onShowAgent={workspaceAgent
        ? workspaceAgentSelection.requestOpen
        : undefined}
      onToggleSlidesMode={toggleSlidesMode}
      onShowWorkspaceHistory={workspaceHistoryRequests.requestOpen}
      onToggleWorkspaceSidebar={toggleWorkspaceSidebar}
      onSwitchMode={(mode) => setEditorState((state) => setEditorMode(state, mode))}
    >
      {surface}
    </DocumentChromeSurface>
  )
  const documentPreambleAreaNode = (
    <ConnectedDocumentPreambleArea
      state={editorState} controller={documentPreambleArea}
      diagnosticMarkers={sourceEditorDiagnosticMarkers}
      languageServiceSession={sourceEditorLanguageServiceSession}
    />
  )
  const selectedVisualStructure = createSelectedVisualStructure({
    selectedSourceRange: editorState.selectedSourceRange, table: tableEditorController.selectedTableInspection,
    mermaid: mermaidEditorController.selectedMermaidInspection
  })
  const externalEditTransitionPhase = externalEditTransition.phase === 'preparing' ? null : externalEditTransition.phase
  const documentPane = renderDocumentChromeSurface(
    <DocumentPane
      state={editorState}
      slidesWorkspace={slidesWorkspace}
      slidesModeEnabled={isSlidesModeEnabled} slidesModePresenterAvailable={isPresenterAvailable}
      onEnterSlidesPresenter={(page) => void presenterController.start(page)} onExitSlidesMode={() => setSlidesModeEnabled(false)}
      sourceMirrorFeedback={sourceDocumentMirror.feedback} sourceMirrorRevealKey={sourceDocumentMirror.revealKey}
      presentedDocumentCaretPositions={documentRenderedFeedback.positions}
      presentedDocumentSelectionBoxes={documentRenderedFeedback.selectionBoxes}
      documentNodePreviewBoxes={sidebarToolNavigation.documentNodes.previewBoxes}
      externalEditTransitionBoxes={externalEditTransition.focusBoxes} externalEditTransitionPhase={externalEditTransitionPhase}
      externalEditTransitionRevealKey={externalEditTransition.revealKey}
      documentCaretMappingPending={documentRenderedFeedback.caretMappingPending}
      documentCaretPresentationKey={documentRenderedFeedback.caretPresentationKey}
      documentSelectionMappingPending={documentRenderedFeedback.selectionMappingPending}
      documentWhitespaceHint={documentWhitespaceHint} whitespaceHintDisplay={activeWhitespaceHintDisplay}
      documentBlankLineInsertionActive={documentBlankLineInsertionActive}
      preambleArea={documentPreambleAreaNode} documentFind={documentFind}
      sourceLensDraft={sourceLensDraft} sourceLensHistoryRequest={sourceLensHistoryRequest}
      sourceLensPendingFinish={sourceLensPendingFinish} sourceLensOwnedToolActive={symbolPaletteController.sourceLensOwned}
      contentPasteSession={contentPasteSession} documentCopySession={documentCopySession}
      documentLinkEditor={documentLinkEditor}
      locale={locale}
      documentFocusRequest={sourceLensFocusReturnRequest +
        symbolPaletteController.documentFocusRequest + visualSourceTools.documentFocusRequest +
        bibliographyController.documentFocusRequest + imagePasteController.documentFocusRequest +
        documentPreambleArea.documentFocusRequest + sidebarToolNavigation.documentFocusRequest}
      canCommitSourceLensDraft={canCommitSourceLensDraft} canOpenSourceLens={canOpenSourceLens}
      sourceLensLanguageContext={sourceLensLanguageContext}
      isSourceLensLanguageServiceDocumentSynced={isSourceLensLanguageServiceDocumentSynced}
      sourceEditorLanguageServiceSession={sourceEditorLanguageServiceSession}
      sourceEditorDiagnosticMarkers={sourceEditorDiagnosticMarkers}
      incrementalSvgRenderJob={incrementalSvgRenderJob} canUseDocumentIntelligence={canUseDocumentIntelligence}
      canHandleDocumentKeys={canHandleDocumentKeys} canCopyDocument={canCopyDocument}
      canCutDocument={canCutDocument} canEditDocument={canEditDocument}
      onIncrementalSvgRenderResult={handleIncrementalSvgRenderResult} onIncrementalSvgRenderError={handleIncrementalSvgRenderError}
      onIncrementalSvgRendererReset={handleIncrementalSvgRendererReset}
      onPagePoint={handlePreviewPagePoint} onPageFollowLink={handlePreviewPageFollowLink}
      onPageDragStart={handlePreviewPageDragStart} onPageDragMove={handlePreviewPageDragMove}
      onPageDragEnd={handlePreviewPageDragEnd} onPageDragCancel={handlePreviewPageDragCancel}
      onPageDoubleClick={handlePreviewPageDoubleClick}
      onKeyDown={documentInputHandlers.handleDocumentKeyDown}
      onCopy={clipboardController.handleCopyCapture} onCut={clipboardController.handleCutCapture}
      onPaste={clipboardController.handlePasteCapture}
      onCompositionStart={documentInputHandlers.handleDocumentCompositionStart}
      onCompositionUpdate={documentInputHandlers.handleDocumentCompositionUpdate}
      onCompositionEnd={documentInputHandlers.handleDocumentCompositionEnd}
      onInput={documentInputHandlers.handleDocumentInputBridgeInput}
      onContextMenu={handleDocumentContextMenu}
      onActivateDocumentSurface={documentPreambleArea.activateDocument}
      onOpenSourceLens={handleOpenSourceLens}
      selectionContext={documentContextChrome.selectionContext}
      functionArgumentEditor={functionArgumentEditor}
      hoverContextTarget={documentContextChrome.hoverTarget}
      onPageHover={documentContextChrome.inspectHover} onClearHoverContext={documentContextChrome.clearHover}
      onBlockCommand={documentBlockActions.onCommand} onBlockAction={documentBlockActions.onAction}
      onOpenQuickInsert={requestQuickInsert}
      selectedVisualStructure={selectedVisualStructure}
      onFormatSelection={executeCurrentSourceCommand} onTextColorSelection={executeCurrentTextColor}
      onExpandSelection={() => documentTargetResolution.runAfterPendingDocumentCommands(selectionLadderController.expand)} onShrinkSelection={() => documentTargetResolution.runAfterPendingDocumentCommands(selectionLadderController.shrink)}
      onOpenTableEditor={tableEditorController.openSelectedTable} onOpenMermaidEditor={mermaidEditorController.open}
      onAskAgent={workspaceAgent && workspaceAgentSelection.context
        ? workspaceAgentSelection.requestOpenWithSelection
        : undefined}
      onCopySelection={isDocumentEditingSurfaceActive && selectedWorkspaceSourceText
        ? clipboardController.copyDocumentSelection
        : undefined}
      onCutSelection={canEditDocument && selectedWorkspaceSourceText
        ? clipboardController.cutDocumentSelection
        : undefined}
      onShowSelectionInNodes={showNodes}
      onChangeSourceLensDraft={handleChangeSourceLensDraft} onCommitSourceLens={handleCommitSourceLens}
      onCancelSourceLens={handleCancelSourceLens} onDismissSourceLens={handleDismissSourceLens}
      onRequestSourceLensFinish={requestSourceLensFinish}
      onSelectContentPasteFormat={clipboardController.selectPasteFormat}
      onDismissContentPaste={() => updateContentPasteSession(null)}
      onSelectDocumentCopyChoice={clipboardController.selectCopyChoice}
      onDismissDocumentCopy={() => updateDocumentCopySession(null)}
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
      data-color-theme={resolvedTheme}
      data-color-theme-preference={colorThemePreference}
      data-locale={locale}
      data-locale-preference={localePreference}
      data-smooth-caret-animation={smoothCaretAnimationEnabled ? 'true' : 'false'}
    >
      <WorkspaceSidebar
        model={workspaceSidebarModel} nodesOpenRequestId={nodesOpenRequestId}
        isSourceVisible={workspaceSessionSurfaceKind === 'editor' && shouldShowSplitSurface}
        onRequestOpenItem={handleRequestOpenItem} onCreateDraft={handleCreateDraftWorkspace}
        onOpenTemplateGallery={() => {
          setTemplateGalleryInitialSelectedSpec(null)
          setIsTemplateGalleryOpen(true)
        }}
        onOpenRecentEntry={handleOpenRecentEntry} onDeleteRecentEntry={handleDeleteRecentEntry}
        onRenameRecentEntry={handleRenameRecentEntry}
        onOpenSourceFile={handleOpenWorkspaceSourceFile} onSwitchMainFile={handleSwitchWorkspaceMainFile}
        onToggleMainFile={handleToggleWorkspaceMainFile} onToggleDocumentFileInvisible={handleToggleDocumentFileInvisible}
        onToggleDocumentFileFocus={handleToggleDocumentFileFocus}
        onCreateWorkspaceEntry={handleCreateWorkspaceEntry} onRenameWorkspaceEntry={handleRenameWorkspaceEntry}
        onMoveWorkspaceEntry={handleMoveWorkspaceEntry} onImportWorkspaceEntries={handleImportWorkspaceEntries}
        resolveDroppedFilePath={workspacePersistence?.resolveDroppedFilePath}
        resolveFileSearchContent={resolveFileSearchContent} fileRevealRequest={workspaceFileRevealRequest}
        onDeleteWorkspaceEntry={handleDeleteWorkspaceEntry}
        onRevealWorkspacePath={handleRevealWorkspacePath} onShowWorkspacePathInfo={handleShowWorkspacePathInfo}
        onOpenWorkspacePath={handleOpenWorkspacePath}
        onCopyWorkspacePath={handleCopyWorkspacePath}
        onCopyWorkspaceText={handleCopyWorkspaceText}
        tooling={workspaceSidebarTooling}
        slides={slidesWorkspace}
        outlineView={outlineSidebarView.view}
        onOutlineViewChange={outlineSidebarView.setView}
      />
      <EditorInteractionShell
        terminalApi={workspaceTerminal} agentApi={workspaceAgent}
        agentSelectionContext={workspaceAgentSelection.context}
        agentAutomaticContext={workspaceAgentContext.automaticContext}
        agentOpenRequest={workspaceAgentSelection.openRequest}
        workspaceAgentAttachmentCandidates={workspaceAgentContext.attachmentCandidates}
        workspaceAgentLinkEntries={workspaceAgentContext.linkNavigationEntries}
        workspaceAgentDocumentContext={workspaceAgentContext.documentContext}
        workspaceAgentHistoryContext={workspaceHistoryRequests.agentContext}
        workspaceRootPath={editorState.workspace.rootPath} resolvedTheme={resolvedTheme}
        onShowWorkspaceHistory={isWorkspaceHistoryAvailable
          ? workspaceHistoryRequests.requestOpen
          : undefined}
        onLocateWorkspaceEntry={handleLocateWorkspaceEntry}
        onOpenWorkspaceSource={handleOpenWorkspaceSourceFile}
        onManageAgentConnections={editorSettings
          ? () => void editorSettings.showSettings('agent')
          : undefined}
        onAgentOpenChange={setIsWorkspaceAgentOpen} onTerminalOpenChange={setIsWorkspaceTerminalOpen} onTerminalMaximizedChange={setIsWorkspaceTerminalMaximized}
        externalEditTransition={editorState.externalEditTransition} onCopy={clipboardController.handleCopyCapture}
        onCut={clipboardController.handleCutCapture}
        onPaste={(event) => {
          imagePasteController.handlePasteCapture(event) || clipboardController.handlePasteCapture(event)
        }}
      >
        <EditorAvailabilityNotices
          compileError={shouldShowCompileNotice ? editorState.compileError : null}
          providerUnavailable={isProviderUnavailable}
        />
        {workspaceSessionSurfaceKind === 'restoring' ? (
          renderDocumentChromeSurface(<WorkspaceSessionRestoringSurface />)
        ) : workspaceSessionSurfaceKind === 'workspace-empty' ? (
          renderDocumentChromeSurface(
            <WorkspaceNoMainDocumentSurface workspace={browsingWorkspaceRecord} />
          )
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
                onActivate={() => setEditorState(activateSourceEditingSurface)}
                onHistory={handleEditorHistory}
                onSelectSourceRange={handleSourceSelection}
              />
            }
            documentPane={documentPane}
          />
        ) : (
          documentPane
        )}
      </EditorInteractionShell>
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
        updateApi={applicationUpdate}
        session={sourceEditorLanguageServiceSession}
        workspace={editorState.workspace}
        document={sourcePaneState.document}
        compileStatus={tinymistCompileStatus}
        fontPreamble={visualSourceTools.fontPreamble}
        onCopy={handleCopyWorkspaceText}
      />
      <VisualSourceToolModals tools={visualSourceTools} />
      <ConnectedQuickInsertRuntime
        api={editorTools}
        documentIntelligence={documentIntelligence}
        editorStateRef={editorStateRef}
        sourceRepository={() => editorSourceRuntimeRef.current.repository}
        documentSourceCommands={documentSourceCommandsRef}
        request={{ ...quickInsertOpenRequest, defaultInvocation: quickInsertDefaultInvocation }}
        visualTools={visualSourceTools}
        symbolPalette={symbolPaletteController}
        sourceLensOwned={Boolean(sourceLensDraft)}
        onInsertMarkup={insertMarkup}
        onOpenAgent={workspaceAgent
          ? workspaceAgentSelection.requestOpenWithAttachment
          : undefined}
      />
      <ConnectedWorkspaceHistoryRuntime
        api={workspaceHistory}
        documentIntelligence={documentIntelligence}
        state={editorState}
        stateRef={editorStateRef}
        setState={setEditorState}
        repository={sourceRepository}
        available={isWorkspaceHistoryAvailable}
        openRequest={workspaceHistoryRequests.openRequest}
        sourceLensActive={Boolean(sourceLensDraft)}
        recoveryRequired={workspaceSaveIssue?.kind === 'missing'}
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
      <AppSettingsSurface api={editorSettings} agentApi={workspaceAgent} />
      <QuickExportNotice notice={exportController.quickExportNotice} />
      <ImagePasteNotice notice={imagePasteController.notice} />
      <WorkspaceSaveNotice
        issue={workspaceSaveIssue}
        message={workspaceSaveIssueMessage}
        saveLabel={t('workspace.restoreFile')}
        saveAsLabel={t('menu.saveAs')}
        useExternalVersionLabel={t('workspace.useExternalVersion')}
        keepCurrentChangesLabel={t('workspace.keepCurrentChanges')}
        onSave={() => void handleSaveWorkspace()}
        onSaveAs={() => void handleSaveWorkspaceAs()}
        onUseExternalVersion={() => void handleUseExternalConflictVersion()}
        onKeepCurrentChanges={() => void handleKeepCurrentConflictVersion()}
      />
      <SlidesModeSuggestionNotice suggestion={slidesModeSuggestion} />
      <PresenterSpeakerView controller={presenterController} />
    </main>
  )
}
