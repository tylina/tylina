import { ExternalEditReviewDialog } from '../document-tools/review-dialog'
import { ViewControlContext } from '../document-tools/use-view-control'
import { WorkspaceLinks } from '../workspace/links-ui'
import { TYLINA_RENDERED_EVENT, activateSourceEditingSurface } from "../editor/state";
import { SplitSurface } from "../split/surface-ui";
import { ConnectedSourcePane } from "../source-editor/connected-pane";
import { ConnectedTemplateGallery } from "../templates/gallery/connected";
import { ExportToolModal } from "../export/tool-ui";
import { QuickExportNotice } from "../export/quick-notice";
import { SymbolPalettePopover } from "../symbols/ui";
import { WorkspaceSidebar } from "../workspace/sidebar-ui";
import { WorkspaceSidebarDrawer } from '../workspace/sidebar-drawer'
import { useCompactViewport, useVisibleViewport } from './compact-viewport'
import { WorkspaceSessionRestoringSurface } from "../workspace/session-surface";
import { WorkspaceNoMainDocumentSurface } from "../document/preview-pane";
import { EditorAvailabilityNotices } from "../app/editor-availability-notices";
import { WorkspaceSaveNotice } from "../workspace/save-notice";
import { ConnectedWorkspaceHistoryRuntime } from "../history/connected-runtime";
import { ConnectedEditorToolsRuntime } from "../app/editor-tools-runtime";
import { VisualSourceToolModals } from "../editor-tools/visual-source-tools";
import { ImagePasteNotice } from "../images/notice";
import { PresenterSpeakerView } from "../presenter/speaker-view";
import { ConnectedContentImportTool } from "../content-import/runtime";
import { ConnectedQuickInsertRuntime } from "../quick-insert/connected-runtime";
import { EditorInteractionShell } from "../workspace/editor-interaction-shell";
import { AppSettingsSurface } from "../settings/surface";
import { SlidesModeSuggestionNotice } from "../workspace/slides-mode-suggestion";
import { useCallback, type JSX } from 'react'
import { HistoryNavigationContext } from '../history/navigation'
import type { GitParagraphHistoryAnchor } from '../git/paragraph-history'
import type { useAppViewModel } from '../App'
import { useEditorHost } from './editor-host'
import { GettingStarted } from './getting-started'
import { SuggestionNotice, SuggestionNotices } from './suggestion-notice'
import { ExternalEditTransitionStatus } from '../workspace/external-edit-transition-status'
import { MainlessSourceSurface } from '../workspace/mainless-source-surface'
import { DocumentPreambleOpenSuggestion } from '../document/preamble-area/open-suggestion'

export function AppSurface(view: ReturnType<typeof useAppViewModel>): JSX.Element {
  const host = useEditorHost()
  const {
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
    workspaceTerminal
  } = view
  const activeWorkspaceRootPath = browsingWorkspaceRecord?.rootPath ?? editorState.workspace.rootPath
  const openGitHistory = useCallback((
    rootPath: string,
    oid?: string,
    paragraph?: GitParagraphHistoryAnchor
  ) => {
    if (activeWorkspaceRootPath === rootPath) {
      workspaceHistoryRequests.requestOpen(undefined, {
        view: 'git',
        gitCommit: oid ?? null,
        gitParagraph: paragraph ?? null
      })
    }
  }, [activeWorkspaceRootPath, workspaceHistoryRequests.requestOpen])
  const compact = useCompactViewport()
  useVisibleViewport()
  const handleAgentOpenChange = useCallback((open: boolean) => {
    setIsWorkspaceAgentOpen(open)
    if (open && compact) setWorkspaceSidebarCollapsed(true)
  }, [compact, setIsWorkspaceAgentOpen, setWorkspaceSidebarCollapsed])
  return (
    <ViewControlContext value={view.viewControl}>
    <HistoryNavigationContext value={openGitHistory}>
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
      <WorkspaceSidebarDrawer open={!isWorkspaceSidebarCollapsed} onClose={() => setWorkspaceSidebarCollapsed(true)}>
      <WorkspaceSidebar
        entryIssue={workspaceEntryIssue} onDismissEntryIssue={dismissWorkspaceEntryIssue}
        model={workspaceSidebarModel} nodesOpenRequestId={nodesOpenRequestId}
        isSourceVisible={workspaceSessionSurfaceKind !== 'restoring' && shouldShowSplitSurface}
        onRequestOpenItem={handleRequestOpenItem} onCreateDraft={() => {
          handleCreateDraftWorkspace(); if (compact) setWorkspaceSidebarCollapsed(true)
        }}
        onOpenTemplateGallery={() => {
          setTemplateGalleryInitialSelectedSpec(null)
          setIsTemplateGalleryOpen(true)
        }}
        onOpenRecentEntry={(entry) => { handleOpenRecentEntry(entry); if (compact) setWorkspaceSidebarCollapsed(true) }} onDeleteRecentEntry={handleDeleteRecentEntry}
        onRenameRecentEntry={handleRenameRecentEntry}
        onOpenSourceFile={handleOpenWorkspaceSourceFile}
        onSwitchMainFile={(path) => { handleSwitchWorkspaceMainFile(path); if (compact) setWorkspaceSidebarCollapsed(true) }}
        onToggleMainFile={handleToggleWorkspaceMainFile} onToggleDocumentFileInvisible={handleToggleDocumentFileInvisible}
        onToggleDocumentFileFocus={handleToggleDocumentFileFocus}
        onCreateWorkspaceEntry={handleCreateWorkspaceEntry} onRenameWorkspaceEntry={handleRenameWorkspaceEntry}
        onMoveWorkspaceEntry={handleMoveWorkspaceEntry} onImportWorkspaceEntries={handleImportWorkspaceEntries}
        onImportWorkspaceFiles={workspacePersistence?.importWorkspaceFiles ? handleImportWorkspaceFiles : undefined}
        resolveDroppedFilePath={workspacePersistence?.resolveDroppedFilePath}
        resolveFileSearchContent={resolveFileSearchContent} fileRevealRequest={workspaceFileRevealRequest}
        onDeleteWorkspaceEntry={handleDeleteWorkspaceEntry}
        onRevealWorkspacePath={workspacePersistence?.revealWorkspacePath ? handleRevealWorkspacePath : undefined}
        onShowWorkspacePathInfo={handleShowWorkspacePathInfo}
        onOpenWorkspacePath={handleOpenWorkspacePath}
        onCopyWorkspacePath={handleCopyWorkspacePath}
        onCopyWorkspaceText={handleCopyWorkspaceText}
        tooling={workspaceSidebarTooling}
        slides={slidesWorkspace}
        outlineView={outlineSidebarView.view}
        onOutlineViewChange={outlineSidebarView.setView}
      />
      </WorkspaceSidebarDrawer>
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
        onAgentOpenChange={handleAgentOpenChange}
        onTerminalOpenChange={setIsWorkspaceTerminalOpen} onTerminalMaximizedChange={setIsWorkspaceTerminalMaximized}
        externalEditTransition={editorState.externalEditTransition} onCopy={clipboardController.handleCopyCapture}
        onCut={clipboardController.handleCutCapture}
        onPaste={(event) => {
          imagePasteController.handlePasteCapture(event) || clipboardController.handlePasteCapture(event)
        }}
      >
        <EditorAvailabilityNotices
          compileError={shouldShowCompileNotice ? editorState.compileError : null}
          providerUnavailable={isProviderUnavailable}
          showEngineOperations={presenterController.stage === "idle"}
        />
        {workspaceSessionSurfaceKind === 'restoring' ? (
          renderDocumentChromeSurface(<WorkspaceSessionRestoringSurface />)
        ) : workspaceSessionSurfaceKind === 'workspace-empty' ? (
          <MainlessSourceSurface workspace={browsingWorkspaceRecord} repository={sourceRepository}
            showSource={shouldShowSplitSurface} documentPane={renderDocumentChromeSurface(
              <WorkspaceNoMainDocumentSurface title={activeWorkspaceTitle} />
            )} />
        ) : shouldShowSplitSurface && sourcePaneModel ? (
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
        <ConnectedTemplateGallery
          stateRef={editorStateRef} setState={setEditorState} provider={documentIntelligence}
          repository={() => editorSourceRuntimeRef.current.repository}
          api={templateGallery}
          initialSelectedSpec={templateGalleryInitialSelectedSpec}
          isOpen={isTemplateGalleryOpen}
          onClose={() => setIsTemplateGalleryOpen(false)}
          onOpenResult={applyPersistedWorkspaceOpenResult}
        />
      ) : null}
      {exportApi ? (
        <ExportToolModal
          delivery={exportApi.delivery}
          isOpen={exportController.isExportToolOpen}
          onClose={exportController.closeExportTool}
          onChooseDestination={exportController.chooseDestination}
          onExport={exportController.runExport}
          onPreview={exportController.previewExport}
        />
      ) : null}
      <WorkspaceLinks />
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
        onImportFontFiles={workspacePersistence?.importWorkspaceFiles ? handleImportWorkspaceFiles : undefined}
        onLocateWorkspaceFile={handleLocateWorkspaceEntry}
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
        gitRootPath={activeWorkspaceRootPath}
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
      <AppSettingsSurface
        api={editorSettings}
        agentApi={workspaceAgent}
        workspaceRootPath={activeWorkspaceRootPath}
      />
      <QuickExportNotice notice={exportController.quickExportNotice} />
      <ImagePasteNotice notice={imagePasteController.notice} />
      <WorkspaceSaveNotice
        issue={workspaceSaveIssue}
        message={workspaceSaveIssueMessage}
        saveLabel={t('workspace.restoreFile')}
        saveAsLabel={t('menu.saveAs')}
        retryLabel={t('common.retry')}
        useExternalVersionLabel={t('workspace.useExternalVersion')}
        keepCurrentChangesLabel={t('workspace.keepCurrentChanges')}
        onSave={() => void handleSaveWorkspace()}
        onSaveAs={host?.workspaceNavigation === false ? undefined : () => void handleSaveWorkspaceAs()}
        onRetry={() => void prepareWorkspaceSave()}
        onUseExternalVersion={() => void handleUseExternalConflictVersion()}
        onKeepCurrentChanges={() => void handleKeepCurrentConflictVersion()}
      />
      {reviewedEdits.offer && reviewedEdits.opened ?
        <ExternalEditReviewDialog offer={reviewedEdits.offer} workspaceLabel={reviewedEdits.workspace}
          onDecision={reviewedEdits.decide} /> : null}
      <SuggestionNotices>
        {reviewedEdits.offer ? <SuggestionNotice icon={null} message={locale === 'zh-CN'
          ? '外部 Agent 提议了源文件修改。' : 'An external agent proposed a source edit.'}>
          <button type="button" onClick={reviewedEdits.open}>{locale === 'zh-CN' ? '审阅修改' : 'Review proposed edit'}</button>
        </SuggestionNotice> : null}
        <DocumentPreambleOpenSuggestion
          visible={Boolean(documentPreambleArea.pendingOpenPrompt)}
          onOpen={documentPreambleArea.confirmOpenPrompt}
          onStay={documentPreambleArea.dismissOpenPrompt}
        />
        {workspaceSessionSurfaceKind === 'editor' ? <GettingStarted locale={locale}
          onWorkspace={host?.workspaceNavigation === false ? undefined : () => setWorkspaceSidebarCollapsed(false)}
          onTemplates={templateGallery ? () => {
            setTemplateGalleryInitialSelectedSpec(null)
            setIsTemplateGalleryOpen(true)
          } : undefined}
          onAgent={workspaceAgent ? workspaceAgentSelection.requestOpen : undefined}
        /> : null}
        <SlidesModeSuggestionNotice suggestion={slidesModeSuggestion} />
        {editorState.externalEditTransition
          ? <ExternalEditTransitionStatus transition={editorState.externalEditTransition} />
          : null}
      </SuggestionNotices>
      <PresenterSpeakerView controller={presenterController} />
    </main>
    </HistoryNavigationContext>
    </ViewControlContext>
  )
}
