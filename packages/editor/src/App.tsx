import { useReviewedEdits } from './document-tools/use-reviewed-edits'
import { EMPTY_TYLINA_OWNED_VIEWS } from '@tylina/editor-host/view-control'
import { useRenameReferences } from './workspace/use-rename-references'
import { createEditorWorkspaceInspection } from './document-tools/workspace-inspection'
import { createEditorFileCommandHandler } from './document-tools/file-commands'
import { useAppViewControl } from './app/use-app-view-control'
import { SourceLensInputHandoffContext } from './source-lens/input-handoff-context'
import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react'
import type { InsertImageCommand } from '@tylina/editor-host/editor-commands'
import {
  TYLINA_RENDERED_EVENT,
  activateSourceEditingSurface,
  applySelectedRenderedSelectionBoxes,
  applySelectedSourceRange,
  canAcceptDocumentInput,
  createDocumentWhitespaceHint,
  isDocumentBlankLineInsertionPoint,
  setEditorMode,
  type DocumentArrowDirection,
  type EditorState
} from './editor/state'
import { useDocumentInputHandlers } from './document/use-document-input-handlers'
import { useDocumentPlannedInput } from './document/use-document-planned-input'
import { useDocumentPageInteractions } from './document/page-interactions'
import { useDocumentCommandQueue } from './document/use-document-command-queue'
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
import { createAppSourcePane } from './app/source-pane-projection'
import { TemplateGalleryModal } from './templates/gallery/ui'
import { ExportToolModal } from './export/tool-ui'
import { useExportController } from './export/use-export-controller'
import { projectWorkspaceSourceSnapshot } from './editor/source-repository/editor-state-projection'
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
import { useAppEditorRuntime, useAppSourceCommandActions, useQuickInsertRequest } from './app/use-app-editor-runtime'
import { useAppEditingPreferences } from './app/use-app-editing-preferences'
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
import { useDocumentRenderedFeedbackMapping } from './document/use-rendered-source-feedback'
import { useSourceDocumentMirrorFeedback } from './document/source-document-mirror'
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
import { readTylinaEditorContext } from './document-tools/editor-context'
import { readActiveMonacoCommandSelection, hasPendingMonacoComposition } from './source-editor/monaco/active-editor-command'
import { useDocumentToolControl } from './document-tools/use-control'
import { AppSettingsSurface } from './settings/surface'
import { createAppHostServices } from './app/host-services'
import { createHostSourceSurfaceResolver } from './app/host-source-navigation'
import { useEditorHost } from './app/editor-host'
import type { QuickInsertInvocation } from './quick-insert/model'
import { createAppWorkspaceSidebarTooling } from './app/workspace-sidebar-tooling'
import { useEditorHistoryCommand } from './app/use-editor-history-command'
import { useSlidesWorkspace } from './document/slides-workspace'
import { useOutlineSidebarViewPreference } from './workspace/outline-view-preference'
import {
  SlidesModeSuggestionNotice,
  useSlidesModeSuggestion
} from './workspace/slides-mode-suggestion'
export function useAppViewModel({ initialEditorState, editorSourceRuntime }: { initialEditorState: EditorState; editorSourceRuntime: EditorSourceRuntime }) {
  const {
    applicationUpdate, documentIntelligence, sourceEditorLanguageService, sourceNavigation, editorSettings,
    workspacePersistence, workspaceHistory, templateGallery, exportApi,
    symbolPalette, editorTools, workspaceTerminal, workspaceAgent, documentToolControl,
    applicationMenu, applicationLifecycle, presenterApi, contentImportApi, helpDocuments, editorCommands
  } = createAppHostServices(useEditorHost())
  const { preference: colorThemePreference, resolvedTheme } = useColorTheme(editorSettings)
  const { preference: localePreference, locale, t } = useI18n()
  const {
    editorState, setEditorState, editorStateRef, editorSourceRuntimeRef,
    documentSourceCommandsRef, replaceEditorState, switchEditorMainFile,
    workspaceSourceProjectionRef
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
  const {
    whitespaceHintDisplay, documentBlockControlMode, documentEnterBehavior,
    smoothCaretAnimationEnabled, automaticPreambleEntryEnabled,
    externalEditAnimationMode, mathConversionMode, setMathConversionMode
  } = useAppEditingPreferences(editorSettings)
  const [isTemplateGalleryOpen, setIsTemplateGalleryOpen] = useState(false)
  const [isWorkspaceTerminalMaximized, setIsWorkspaceTerminalMaximized] = useState(false)
  const [isWorkspaceTerminalOpen, setIsWorkspaceTerminalOpen] = useState(false)
  const [isWorkspaceAgentOpen, setIsWorkspaceAgentOpen] = useState(false)
  const [workspaceFileRevealRequest, setWorkspaceFileRevealRequest] =
    useState<WorkspaceSidebarFileRevealRequest | null>(null)
  const workspaceFileRevealRequestIdRef = useRef(0)
  const renameReferences = useRenameReferences(editorStateRef)
  const [templateGalleryInitialSelectedSpec, setTemplateGalleryInitialSelectedSpec] = useState<string | null>(null)
  const externalEditTransition = useExternalEditTransition({ provider: documentIntelligence, mode: externalEditAnimationMode, editorState, editorStateRef, setEditorState, replaceEditorState })
  const {
    agentFileOwner, getMainlessHistoryTarget,
    workspaceRecentEntries,
    browsingWorkspaceRecord,
    activeRecentEntryKind,
    workspaceFolderPaths,
    hasLoadedWorkspaceSession,
    hasUnsavedChanges,
    workspaceSaveIssue, workspaceEntryIssue, dismissWorkspaceEntryIssue,
    applyPersistedWorkspaceOpenResult,
    handleOpenPreparedWorkspace,
    prepareApplicationClose,
    prepareWorkspaceSave,
    prepareGitMutation,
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
    handleImportWorkspaceEntries, handleImportWorkspaceFiles,
    handleDeleteWorkspaceEntry,
    handleRevealWorkspacePath,
    handleShowWorkspacePathInfo,
    handleOpenWorkspacePath,
    handleCopyWorkspacePath,
    handleCopyWorkspaceText
  } = useWorkspaceSession({
    prepareRenameReferences: renameReferences.prepare,
    editorSourceRuntimeRef, workspaceSourceProjectionRef,
    workspacePersistence,
    workspaceIdentity: () => editorSourceRuntimeRef.current.repository.getSnapshot().id,
    editorState,
    editorStateRef,
    setEditorState,
    replaceEditorState,
    switchEditorMainFile,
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
    saveWorkspace: prepareWorkspaceSave,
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
    // The snapshot is canonical; preview-only animation must not delay freezing a tool receipt.
    sourceRevision: editorState.workspace.sourceRevision, stable: true
  })
  useWorkspaceFileMenu({
    applicationMenu,
    canSave: hasLoadedWorkspaceSession,
    canShowHistory: isWorkspaceHistoryAvailable,
    recentEntries: workspaceRecentEntries,
    onNewDraft: handleCreateDraftWorkspace,
    onOpenWorkspaceItem: handleRequestOpenItem,
    onOpenRecentEntry: handleOpenRecentEntry,
    onSave: handleSaveWorkspace,
    onSaveAs: handleSaveWorkspaceAs
  })
  useHelpDocumentOpen(helpDocuments, hasLoadedWorkspaceSession, handleOpenPreparedWorkspace)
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
    sourceLensInputHandoff,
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
  const documentCommands = useDocumentCommandQueue()
  const canEditDocument = canAcceptDocumentInput({
    state: editorState,
    hasDocumentIntelligence: Boolean(documentIntelligence),
    hasCanonicalSelection: Boolean(sourceSelection),
    hasPendingDocumentCommand: documentCommands.pending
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
      return insertQueuedSourceSurfaceText(text)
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
  const quickInsertDefaultInvocation: QuickInsertInvocation =
    documentBlankLineInsertionActive ? 'blank-line' : 'general'
  const sourceRepository = editorSourceRuntimeRef.current.repository
  const { sourcePaneModel, sourcePaneState } = createAppSourcePane(editorState, sourceRepository, isBrowsingWorkspaceWithoutMain)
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
    hasActiveSourceLens: Boolean(sourceLensDraft),
    automaticEntryEnabled: automaticPreambleEntryEnabled,
    resolveDocumentTargetMoveRef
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
  renameReferences.session.current = sourceEditorLanguageServiceSession
  const isSourceLensLanguageServiceDocumentSynced = Boolean(
    sourceLensLanguageContext &&
      syncedSourceEditorDocument?.uri === sourceLensLanguageContext.document.uri &&
      syncedSourceEditorDocument.version === sourceLensLanguageContext.document.version
  )
  toggleDocumentPreambleAreaRef.current = documentPreambleArea.toggle
  documentTargetSourceSurfaceResolverRef.current = createHostSourceSurfaceResolver(
    sourceNavigation, documentPreambleArea.openForSourceEdit
  )
  const insertQueuedSourceSurfaceText = (text: string): boolean =>
    (!sourceLensInputHandoff.isActive() && (
      documentPreambleArea.insertText(text) || documentPreambleArea.insertPendingOpenText(text)
    )) || insertQueuedSourceLensText(text)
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
    commandQueue: documentCommands.queue,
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
    requestSourceLensHistory, editorStateRef, editorSourceRuntimeRef, getMainlessHistoryTarget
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
    citationFileOwner: agentFileOwner,
    navigation: sidebarToolNavigation,
    sourceLens: {
      draft: sourceLensDraft,
      change: handleChangeSourceLensDraft,
      finish: requestSourceLensFinish,
      cancel: handleCancelSourceLens
    },
    prepareGitMutation,
    copyText: handleCopyWorkspaceText
  })
  const exportController = useExportController({
    api: exportApi,
    session: sourceEditorLanguageServiceSession,
    getWorkspace: () => projectWorkspaceSourceSnapshot(
      editorStateRef.current, editorSourceRuntimeRef.current!.repository.getSnapshot()
    ).workspace,
    canExport: !isBrowsingWorkspaceWithoutMain && editorState.preview.kind === 'typst',
    documentIntelligence,
    renderedPages: editorState.preview.snapshot.pages
  })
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
  const currentSourceRepository = useCallback(() => editorSourceRuntimeRef.current.repository, [editorSourceRuntimeRef])
  const documentLinkEditor = useDocumentLinkEditor({
    api: documentIntelligence, state: editorState, stateRef: editorStateRef, repository: currentSourceRepository, documentCommands: documentSourceCommandsRef.current!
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
    commandQueue: documentCommands.queue,
    documentIntelligence,
    editorStateRef,
    setEditorState,
    renderedPositionPreferenceRef,
    presentedDocumentFeedbackRef,
    sourceCommands: documentSourceCommandsRef.current,
    hasSourceLens: () => Boolean(sourceLensDraftRef.current ||
      documentSelectionActivationRequestRef.current ||
      pendingAnchoredSourceLensTriggerRef.current),
    hasDocumentPreamble: documentPreambleArea.hasSession,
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
  const scheduleDocumentInput = (action: () => unknown, onSourceLens?: () => unknown): void => {
    if (documentPreambleArea.preparePendingOpenInput() && onSourceLens) { onSourceLens(); return }
    documentTargetResolution.runAfterPendingDocumentCommands(action, onSourceLens)
  }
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
    insertSourceLensText: insertQueuedSourceSurfaceText, queuePendingSourceLensAction, readPendingSourceLensSelection, cutPendingSourceLensSelection,
    cutDocumentSelection: () => {
      resolveDocumentDeletion('delete')
      return true
    },
    isInlineRawInputActive: documentPlannedInput.isInlineRawInputActive,
    pasteInlineRawText: (text) => Boolean(documentPlannedInput.pasteText(text)),
    scheduleDocumentAction: scheduleDocumentInput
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
    sourceRepository: () => editorSourceRuntimeRef.current.repository,
    languageServiceSession: sourceEditorLanguageServiceSession,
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
    insertSourceLensText: insertQueuedSourceSurfaceText,
    scheduleDocumentInput,
    pendingAnchoredSourceLensTriggerRef,
    hasSourceLensInput: sourceLensInputHandoff.isActive
  })
  const hasTransientPresenterEditor = useCallback(() => {
    const repository = editorSourceRuntimeRef.current!.repository
    return Boolean(
      sourceLensDraftRef.current ||
      editorStateRef.current.documentNodeDragPreview ||
      editorStateRef.current.documentComposition ||
      repository.hasActiveComposition() || hasPendingMonacoComposition() || documentInputHandlers.hasPendingComposition() || editorStateRef.current.activeEditingSurface === 'preamble'
    )
  }, [sourceLensDraftRef, documentInputHandlers.hasPendingComposition])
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
  const viewControl = useAppViewControl({
    scope: browsingWorkspaceRecord?.rootPath ?? editorState.workspace.rootPath,
    state: { ...EMPTY_TYLINA_OWNED_VIEWS, mode: editorState.mode, slides: isSlidesModeEnabled, workspace: !isWorkspaceSidebarCollapsed,
      agent: workspaceAgent ? isWorkspaceAgentOpen : null, terminal: workspaceTerminal ? isWorkspaceTerminalOpen : null,
      templates: templateGallery ? isTemplateGalleryOpen : null },
    editorStateRef, setEditorState, setSlidesModeEnabled, setWorkspaceSidebarCollapsed,
    setIsTemplateGalleryOpen, setTemplateGalleryInitialSelectedSpec,
    hasTransientEditor: () => Boolean(sourceLensDraftRef.current || documentInputHandlers.hasPendingComposition() ||
      hasPendingMonacoComposition() || editorSourceRuntimeRef.current!.repository.hasActiveComposition())
  })
  const reviewedEdits = useReviewedEdits(documentToolControl, agentFileOwner, hasTransientPresenterEditor,
    browsingWorkspaceRecord?.rootPath ?? editorState.workspace.rootPath,
    browsingWorkspaceRecord ? browsingWorkspaceRecord.mainFilePath : editorState.workspace.mainFilePath,
    agentFileOwner?.identity())
  useDocumentToolControl({
    reviewEdits: reviewedEdits.request,
    workspaceInspection: createEditorWorkspaceInspection(agentFileOwner),
    fileCommand: createEditorFileCommandHandler(agentFileOwner, () => Boolean(sourceLensDraftRef.current ||
      documentInputHandlers.hasPendingComposition() || hasPendingMonacoComposition() ||
      editorSourceRuntimeRef.current.repository.hasActiveComposition())),
    viewControl, presenterControl: presenterController.control,
    readEditorContext: () => readTylinaEditorContext(
      editorStateRef.current, readActiveMonacoCommandSelection(), sourceLensDraftRef.current,
      editorSourceRuntimeRef.current!.repository.getSnapshot()
    ),
    api: documentToolControl,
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
    languageServiceSession: sourceEditorLanguageServiceSession,
    documentIntelligence
  })
  const renderDocumentChromeSurface = (surface: JSX.Element): JSX.Element => (
    <SourceLensInputHandoffContext.Provider value={{ handoff: sourceLensInputHandoff, commandsPending: documentCommands.pending, compositionActive: documentInputHandlers.compositionActive }}>
    <DocumentChromeSurface
      chromeEnabled={!isWorkspaceTerminalMaximized}
      editorMode={editorState.mode}
      isWorkspaceSidebarCollapsed={isWorkspaceSidebarCollapsed}
      isWorkspaceHistoryAvailable={isWorkspaceHistoryAvailable}
      isSlidesModeEnabled={isSlidesModeEnabled}
      isAgentOpen={isWorkspaceAgentOpen}
      onToggleAgent={workspaceAgent
        ? workspaceAgentSelection.requestToggle
        : undefined}
      onToggleSlidesMode={toggleSlidesMode}
      onShowWorkspaceHistory={workspaceHistoryRequests.requestOpen}
      onToggleWorkspaceSidebar={toggleWorkspaceSidebar}
      onSwitchMode={(mode) => setEditorState((state) => setEditorMode(state, mode))}
    >
      {surface}
    </DocumentChromeSurface>
    </SourceLensInputHandoffContext.Provider>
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
      externalEditTransitionMotionKey={externalEditTransition.focusMotionKey}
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
      canHandleDocumentKeys={canHandleDocumentKeys || sourceLensInputHandoff.isActive()} canCopyDocument={canCopyDocument}
      canCutDocument={canCutDocument} canEditDocument={canEditDocument}
      canCaptureDocumentInput={canEditDocument || sourceLensInputHandoff.isActive() || documentInputHandlers.compositionActive}
      onIncrementalSvgRenderResult={handleIncrementalSvgRenderResult} onIncrementalSvgRenderError={handleIncrementalSvgRenderError}
      onIncrementalSvgRendererReset={handleIncrementalSvgRendererReset}
      onPagePoint={handlePreviewPagePoint} onPageFollowLink={handlePreviewPageFollowLink}
      onPageDragStart={handlePreviewPageDragStart} onPageDragMove={handlePreviewPageDragMove}
      onPageDragEnd={handlePreviewPageDragEnd} onPageDragCancel={handlePreviewPageDragCancel}
      onPageDoubleClick={handlePreviewPageDoubleClick}
      onKeyDown={(event) => {
        if (!documentPreambleArea.handleOpenPromptKeyDown(event)) {
          documentInputHandlers.handleDocumentKeyDown(event)
        }
      }}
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
  return {
    workspaceEntryIssue, dismissWorkspaceEntryIssue, reviewedEdits,
    activeWorkspaceTitle, applicationUpdate, applyPersistedWorkspaceOpenResult, browsingWorkspaceRecord,
    clipboardController, colorThemePreference, contentImportApi,
    document, documentIntelligence, documentPane, documentPreambleArea,
    documentSourceCommandsRef, editorSettings, editorSourceRuntimeRef,
    editorState, editorStateRef, editorTools,
    exportApi, exportController, handleCopyWorkspacePath,
    handleCopyWorkspaceText, handleCreateDraftWorkspace, handleCreateWorkspaceEntry,
    handleDeleteRecentEntry, handleDeleteWorkspaceEntry, handleEditorHistory,
    handleImportWorkspaceEntries, handleImportWorkspaceFiles, handleKeepCurrentConflictVersion, handleLocateWorkspaceEntry,
    handleMoveWorkspaceEntry, handleOpenRecentEntry, handleOpenWorkspacePath,
    handleOpenWorkspaceSourceFile, handleRenameRecentEntry, handleRenameWorkspaceEntry,
    handleRequestOpenItem, handleRevealWorkspacePath, handleSaveWorkspace,
    handleSaveWorkspaceAs, prepareWorkspaceSave, handleShowWorkspacePathInfo, handleSourceSelection,
    handleSwitchWorkspaceMainFile, handleToggleDocumentFileFocus, handleToggleDocumentFileInvisible,
    handleToggleWorkspaceMainFile, handleUseExternalConflictVersion, imagePasteController,
    insertMarkup, isProviderUnavailable, isTemplateGalleryOpen,
    isWorkspaceHistoryAvailable, isWorkspaceSidebarCollapsed, locale,
    localePreference, mathConversionMode, nodesOpenRequestId,
    outlineSidebarView, presenterController, quickInsertDefaultInvocation,
    quickInsertOpenRequest, renderDocumentChromeSurface, resolveFileSearchContent,
    resolvedTheme, setEditorState, setIsTemplateGalleryOpen,
    setIsWorkspaceAgentOpen, setIsWorkspaceTerminalMaximized, setIsWorkspaceTerminalOpen,
    setMathConversionMode, setTemplateGalleryInitialSelectedSpec, shouldShowCompileNotice,
    shouldShowSplitSurface, slidesModeSuggestion, slidesWorkspace,
    smoothCaretAnimationEnabled, sourceEditorDiagnosticMarkers, sourceEditorLanguageServiceSession,
    sourceLensDraft, sourcePaneModel, sourcePaneState,
    sourceRepository, symbolPalette, symbolPaletteController,
    syncedSourceEditorDocument, t, templateGallery,
    templateGalleryInitialSelectedSpec, tinymistCompileStatus, visualSourceTools,
    workspaceAgent, workspaceAgentContext, workspaceAgentSelection,
    workspaceFileRevealRequest, workspaceHistory, workspaceHistoryRequests,
    workspacePersistence, workspaceSaveIssue, workspaceSaveIssueMessage,
    workspaceSessionSurfaceKind, workspaceSidebarModel, workspaceSidebarTooling, setWorkspaceSidebarCollapsed,
    workspaceTerminal, viewControl
  }
}
