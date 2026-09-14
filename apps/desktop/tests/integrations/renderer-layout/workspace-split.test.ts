import { readFileSync } from 'node:fs'

import { describe, expect, test } from 'vitest'

import { createLayoutTestPaths, readRendererStyles } from './helpers'

const paths = createLayoutTestPaths()

describe('Typst preview layout CSS: workspace split', () => {
  test('exposes only Document and Split as user-facing mode toggle targets', () => {
    const appSource = (readFileSync(paths.appPath, 'utf8') + readFileSync(paths.appSurfacePath, 'utf8'))
    const appChromeSource = readFileSync(paths.appChromePath, 'utf8')
    const productModeCycle = appChromeSource.match(
      /const nextProductMode: Record<Mode, Mode> = \{[\s\S]+?\n\}/
    )?.[0] ?? ''

    expect(productModeCycle).toContain("document: 'split'")
    expect(productModeCycle).toContain("split: 'document'")
    expect(productModeCycle).toContain("source: 'split'")
    expect(productModeCycle).not.toContain("document: 'source'")
    expect(appChromeSource).not.toContain('nextMode[currentState.mode]')
    expect(appChromeSource).not.toContain("editorState.mode === 'source' ?")
    expect(appSource).toContain('shouldShowSplitSurface')
    expect(appSource).toContain(
      "const shouldShowSplitSurface = editorState.mode === 'split' || editorState.mode === 'source'"
    )
  })

  test('renders a collapsible Typora-like workspace sidebar from the workspace model', () => {
    const appSource = (readFileSync(paths.appPath, 'utf8') + readFileSync(paths.appSurfacePath, 'utf8'))
    const appChromeSource = readFileSync(paths.appChromePath, 'utf8')
    const appWindowEditorEffectsSource = readFileSync(
      paths.appWindowEditorEffectsPath,
      'utf8'
    )
    const appPreferencesSource = readFileSync(paths.appPreferencesPath, 'utf8')
    const workspaceUseSessionSource = readFileSync(paths.workspaceUseSessionPath, 'utf8')
    const workspaceViewCommandsSource = readFileSync(paths.workspaceViewCommandsPath, 'utf8')
    const styles = readRendererStyles(paths)
    const workspaceSidebarUiSource = readFileSync(paths.workspaceSidebarUiPath, 'utf8')
    const workspaceCollectionsUiSource = readFileSync(
      paths.workspaceCollectionsUiPath,
      'utf8'
    )
    const workspaceRecentItemSource = readFileSync(paths.workspaceRecentItemPath, 'utf8')
    const workspaceSidebarResizeSource = readFileSync(
      paths.workspaceSidebarResizePath,
      'utf8'
    )
    const workspaceFileTreeSource = readFileSync(paths.workspaceFileTreePath, 'utf8')
    const titlebarButtonStyles =
      styles.match(
        /\.workspaceSidebarTopToggle,\n\.workspaceSidebarCornerToggle,\n\.agentButton,\n\.historyButton,\n\.previewZoomResetButton,\n\.slidesModeButton,\n\.modeButton \{[\s\S]+?\n\}/
      )?.[0] ??
      ''

    expect(appSource).toContain("from './workspace/sidebar-ui'")
    expect(appSource).toContain("from './workspace/use-sidebar-model'")
    expect(appSource).toContain('useWorkspaceSidebarModel')
    expect(workspaceUseSessionSource).toContain('openWorkspaceSourceFile')
    expect(workspaceUseSessionSource).toContain("editorFileTarget: 'main'")
    expect(appSource).toContain('workspaceSidebarModel')
    expect(appSource).toContain('useWorkspaceViewCommands')
    expect(workspaceViewCommandsSource).toContain('createInitialWorkspaceSidebarCollapsedState')
    expect(appSource).toContain("from './app/chrome'")
    expect(appPreferencesSource).toContain('WORKSPACE_SIDEBAR_COLLAPSED_STORAGE_KEY')
    expect(appPreferencesSource).toContain('return true')
    expect(appPreferencesSource).toContain('window.localStorage.setItem(')
    expect(appPreferencesSource).toContain('String(isCollapsed)')
    expect(appSource).toContain("data-workspace-sidebar-collapsed={isWorkspaceSidebarCollapsed ? 'true' : 'false'}")
    expect(appChromeSource).toContain('workspaceSidebarTopToggle')
    expect(appChromeSource).not.toContain('workspaceSidebarTopToggleIcon')
    expect(appChromeSource).toContain("'workspace.open' : 'workspace.close'")
    expect(appSource).toContain('<WorkspaceSidebar')
    expect(appChromeSource).toContain('<AppTitlebar')
    expect(appSource).toContain('onRequestOpenItem')
    expect(workspaceUseSessionSource).toContain('handleRequestOpenItem')
    expect(appSource).not.toContain('onRequestOpenFile')
    expect(appSource).not.toContain('onRequestOpenFolder')
    expect(appSource).toContain('onCreateDraft')
    expect(appChromeSource).toContain('appTitlebar')
    expect(appSource).toContain('useWindowEditorEffects')
    expect(appWindowEditorEffectsSource).toContain('createWindowDocumentTitle')
    expect(appWindowEditorEffectsSource).toContain(
      'document.title = createWindowDocumentTitle(activeWorkspaceTitle)'
    )
    expect(appChromeSource).toContain('data-titlebar-revealed')
    expect(appChromeSource).toContain('useAppTitlebarChrome')
    expect(appChromeSource).toContain('handleAppPointerMove')
    expect(appChromeSource).toContain('isPointerNearAppTitlebar')
    expect(appChromeSource).toContain('titlebarRevealTimeoutRef')
    expect(appSource).not.toContain('<AppTitlebar')
    expect(appSource).toContain('const renderDocumentChromeSurface =')
    expect(appChromeSource).toContain("dock={hosted ? 'right' : chrome.titlebarChromeDock}")
    expect(appSource).toContain('onSwitchMainFile')
    expect(workspaceSidebarUiSource).toContain('data-testid="workspace-sidebar"')
    expect(workspaceSidebarUiSource).toContain('data-collapsed={model.isCollapsed ?')
    expect(workspaceSidebarUiSource).not.toContain('workspaceSidebarToggle')
    expect(workspaceSidebarUiSource).not.toContain('workspaceSidebarTopToggle')
    expect(workspaceSidebarUiSource).not.toContain('onToggleCollapsed')
    expect(workspaceSidebarUiSource).toContain('workspaceSidebarView')
    expect(workspaceSidebarUiSource).toContain(
      "type WorkspaceSidebarView = 'workspaces' | 'files'"
    )
    expect(workspaceSidebarUiSource).toContain(
      'useState<WorkspaceSidebarView>(() =>'
    )
    expect(workspaceSidebarUiSource).toContain(
      "shouldAutoShowFiles ? 'files' : 'workspaces'"
    )
    expect(workspaceSidebarUiSource).toContain("activeRecentEntry?.kind === 'workspace'")
    expect(workspaceSidebarUiSource).toContain("setWorkspaceSidebarView('workspaces')")
    expect(workspaceSidebarUiSource).toContain('createNextWorkspaceSidebarView')
    expect(workspaceSidebarUiSource).toContain("return canShowFiles ? 'files' : 'workspaces'")
    expect(workspaceSidebarUiSource).toContain("return 'workspaces'")
    expect(workspaceSidebarUiSource).toContain('workspaceSidebarViewToggle')
    expect(workspaceSidebarUiSource).toContain('data-sidebar-view-toggle')
    expect(workspaceSidebarUiSource).not.toContain('workspaceSidebarViewButtons')
    expect(workspaceSidebarUiSource).not.toContain('workspaceSidebarViewButton')
    expect(workspaceSidebarUiSource).not.toContain('data-sidebar-view="workspaces"')
    expect(workspaceSidebarUiSource).not.toContain('data-sidebar-view="files"')
    expect(workspaceSidebarUiSource).not.toContain('data-sidebar-view="outline"')
    expect(workspaceSidebarUiSource).not.toContain('workspaceSidebarBackButton')
    expect(workspaceSidebarUiSource).not.toContain('IconChevronLeft')
    expect(workspaceSidebarUiSource).not.toContain("'outline'")
    expect(workspaceSidebarUiSource).not.toContain('IconHierarchy')
    expect(workspaceSidebarUiSource).not.toContain('workspaceSidebarOutline')
    expect(workspaceSidebarUiSource).not.toContain('workspaceOutlineEmpty')
    expect(workspaceSidebarUiSource).not.toContain('Tinymist documentSymbol')
    expect(workspaceFileTreeSource).toContain('data-workspace-kind={workspace.kind}')
    expect(workspaceFileTreeSource).toContain('data-active={workspace.isActive ?')
    expect(workspaceSidebarUiSource).toContain('workspaceSidebarRecent')
    expect(workspaceSidebarUiSource).toContain('workspaceSidebarHeader')
    expect(workspaceSidebarUiSource).toContain('workspaceSidebarTitle')
    expect(workspaceSidebarUiSource).not.toContain('workspaceSidebarFooterLabel')
    expect(workspaceSidebarUiSource).not.toContain('workspaceSidebarFooter')
    expect(workspaceSidebarUiSource).not.toContain('workspaceSidebarActions')
    expect(workspaceSidebarUiSource).not.toContain('workspaceActionIcon')
    expect(workspaceSidebarUiSource).not.toContain('Documents</span>')
    expect(workspaceSidebarUiSource).toContain(
      "from '@tabler/icons-react/dist/esm/icons/IconFolder.mjs'"
    )
    expect(workspaceSidebarUiSource).not.toMatch(
      /import\s*\{[^}]*\}\s*from '@tabler\/icons-react'/u
    )
    expect(workspaceSidebarUiSource).toContain('data-workspace-action="open-item"')
    expect(workspaceSidebarUiSource).not.toContain('data-workspace-action="open-file"')
    expect(workspaceSidebarUiSource).not.toContain('data-workspace-action="open-folder"')
    expect(workspaceSidebarUiSource).toContain('data-workspace-action="new-draft"')
    expect(workspaceSidebarUiSource).not.toContain('data-workspace-action="new-draft-row"')
    expect(workspaceSidebarUiSource).toContain('entries={filteredRecentEntries}')
    expect(workspaceCollectionsUiSource).toContain('section.entries.map')
    expect(workspaceRecentItemSource).toContain('workspaceRecentKind')
    expect(workspaceRecentItemSource).toContain('workspaceRecentTitle')
    expect(workspaceRecentItemSource).toContain('workspaceRecentPath')
    expect(workspaceRecentItemSource).toContain('workspaceRecentSummary')
    expect(workspaceFileTreeSource).toContain(
      'data-unsaved={workspace.hasUnsavedChanges ?'
    )
    expect(workspaceFileTreeSource).toContain('workspaceGroupMeta')
    expect(workspaceFileTreeSource).toContain('createWorkspaceGroupMetaLabel')
    expect(workspaceFileTreeSource).toContain('workspaceCurrentHeader')
    expect(workspaceFileTreeSource).toContain('workspaceCurrentTitle')
    expect(workspaceFileTreeSource).toContain('workspace.entryCount')
    expect(workspaceFileTreeSource).not.toContain('workspaceResourceTree')
    expect(workspaceSidebarUiSource).toContain('WorkspaceTreeContextMenu')
    expect(workspaceFileTreeSource).toContain('createVisibleWorkspaceTreeItems')
    expect(workspaceFileTreeSource).toContain('data-workspace-root-drop-zone')
    expect(workspaceFileTreeSource).toContain('visibleTreeItems.map')
    expect(workspaceFileTreeSource).toContain("item.kind === 'folder'")
    expect(workspaceFileTreeSource).toContain('className="workspaceFolderItem"')
    expect(workspaceFileTreeSource).toContain('data-main={item.isMain ?')
    expect(workspaceFileTreeSource).toContain('data-can-open-main={item.canOpenAsMain ?')
    expect(workspaceFileTreeSource).toContain('onDoubleClick')
    expect(workspaceFileTreeSource).toContain('item.canOpenAsMain')
    expect(workspaceFileTreeSource).toContain('onSwitchMainFile(item.path)')
    expect(workspaceFileTreeSource).not.toContain('setWorkspaceMainFile(')
    expect(styles).toContain('.workspaceSidebar')
    expect(styles).toContain(".app[data-workspace-sidebar-collapsed='false']")
    expect(styles.match(/\.workspaceSidebar \{[\s\S]+?\n\}/)?.[0] ?? '')
      .toContain('width: 100%;')
    expect(styles).toContain(
      'grid-template-columns: var(--workspace-sidebar-width, 280px) minmax(0, 1fr);'
    )
    expect(workspaceSidebarUiSource).toContain('<WorkspaceSidebarResizeHandle />')
    expect(workspaceSidebarResizeSource).toContain('role="separator"')
    expect(workspaceSidebarResizeSource).toContain('setPointerCapture')
    expect(workspaceSidebarResizeSource).toContain('WORKSPACE_SIDEBAR_WIDTH_STORAGE_KEY')
    expect(styles).toContain('.workspaceSidebarResizeHandle')
    expect(styles).toContain('cursor: col-resize;')
    expect(styles).toContain('.workspaceSidebar[data-collapsed=\'true\']')
    expect(styles).toContain('display: none;')
    expect(styles).toContain('.workspaceSidebarTopToggle')
    expect(styles).toContain('.workspaceSidebarHeader')
    expect(styles.match(/\.workspaceSidebarHeader \{[\s\S]+?\n\}/)?.[0] ?? '')
      .toContain('flex: 0 0 52px;')
    expect(styles).toContain('.workspaceSidebarViewToggle')
    expect(styles).not.toContain('.workspaceSidebarViewButtons')
    expect(styles).not.toContain('.workspaceSidebarViewButton')
    expect(styles).toContain('.workspaceSidebarTitle')
    expect(styles).toContain('.workspaceSidebarRecent')
    expect(
      styles.match(/\.workspaceSidebarRecent \{[\s\S]+?\n\}/)?.[0] ?? ''
    ).not.toContain('border-bottom')
    expect(styles).not.toContain('.workspaceSidebarActions')
    expect(styles).not.toContain('.workspaceActionButton')
    expect(styles).not.toContain('.workspaceActionIcon')
    expect(styles).toContain('.workspaceRecentButton')
    expect(styles).toContain('.workspaceRecentKind')
    expect(styles).toContain('.workspaceRecentPath')
    expect(styles).toContain('.workspaceRecentSummary')
    const recentDeleteButtonStyles =
      styles.match(/\.workspaceRecentDeleteButton \{[\s\S]+?\n\}/)?.[0] ?? ''
    const recentCreateButtonStyles =
      styles.match(/\.workspaceRecentCreateIconButton \{[\s\S]+?\n\}/)?.[0] ?? ''
    expect(recentDeleteButtonStyles).not.toContain('box-shadow')
    expect(recentDeleteButtonStyles).not.toContain('border-radius')
    expect(recentCreateButtonStyles).not.toContain('box-shadow')
    expect(recentCreateButtonStyles).not.toContain('border-radius')
    expect(styles.match(/\.workspaceRecentItem \{[\s\S]+?\n\}/)?.[0] ?? '').toContain(
      'border-bottom: 1px solid #ededed;'
    )
    expect(styles).not.toContain('.workspaceRecentItem:nth-last-child(2)')
    expect(styles).toContain('.workspaceCurrentHeader')
    expect(styles).toContain('.workspaceCurrentTitle')
    expect(styles.match(/\.workspaceSidebarBody \{[\s\S]+?\n\}/)?.[0] ?? '').toContain(
      'flex-direction: column;'
    )
    expect(styles.match(/\.workspaceGroup \{[\s\S]+?\n\}/)?.[0] ?? '').toContain(
      'flex: 1 0 auto;'
    )
    expect(styles).toContain('.workspaceFileTree {\n  flex: 1 0 auto;')
    expect(styles).not.toContain('.workspaceSidebarFooter')
    expect(styles).not.toContain(".workspaceSidebar[data-chrome-revealed='true'] .workspaceSidebarFooter")
    expect(styles).not.toContain('.workspaceSidebar:focus-within .workspaceSidebarFooter')
    expect(styles).not.toContain('.workspaceSidebar:hover .workspaceSidebarFooter')
    expect(styles).not.toContain('.workspaceSidebarFooterButton')
    expect(styles).not.toContain('.workspaceSidebarFooterLabel')
    expect(styles).not.toContain('.workspaceOutlineEmpty')
    const toolDockStyles =
      styles.match(/\.workspaceSidebarToolDock \{[\s\S]+?\n\}/)?.[0] ?? ''
    expect(toolDockStyles).toContain('background: var(--tylina-surface-subtle);')
    expect(toolDockStyles).toContain('opacity: 0;')
    expect(toolDockStyles).toContain('pointer-events: none;')
    expect(styles).toContain('.workspaceSidebarToolDock:hover')
    expect(styles).toContain(
      ".workspaceSidebar[data-tool-dock-revealed='true'] .workspaceSidebarToolDock"
    )
    expect(styles.match(
      /\.workspaceSidebarToolDock:hover,[\s\S]+?\.workspaceSidebarTools\[data-active='true'\][\s\S]+?\n\}/
    )?.[0] ?? '').toContain('pointer-events: auto;')
    expect(styles).toContain(".workspaceSidebarTools[data-active='true'] .workspaceSidebarToolDock")
    expect(styles).toContain('.workspaceSidebarToolDock:has(button:focus-visible)')
    expect(styles.match(/\.workspaceSidebarToolPanel \{[\s\S]+?\n\}/)?.[0] ?? '')
      .toContain('inset: 0;')
    expect(styles.match(/\.workspaceSidebarToolContent \{[\s\S]+?\n\}/)?.[0] ?? '')
      .toContain('padding: 8px 8px 48px;')
    expect(
      styles.match(/\.workspaceSidebarToolContent\[data-tool='nodes'\] \{[\s\S]+?\n\}/)?.[0] ?? ''
    ).toContain('padding: 0 8px 48px;')
    expect(styles.match(/\.documentNodesScope \{[\s\S]+?\n\}/)?.[0] ?? '')
      .not.toContain('position: sticky;')
    expect(styles.match(/\.documentNodesTree \{[\s\S]+?\n\}/)?.[0] ?? '')
      .toContain('overflow-y: auto;')
    expect(
      styles.match(
        /\.workspaceContextMenuButton\.documentNodeContextMenuButton \{[\s\S]+?\n\}/
      )?.[0] ?? ''
    ).toContain('grid-template-columns: 20px minmax(0, 1fr) auto;')
    expect(styles.match(/\.documentNodeContextMenu \{[\s\S]+?\n\}/)?.[0] ?? '')
      .toContain('width: 210px;')
    expect(styles).toContain('.appTitlebar')
    expect(styles).not.toContain('.appTitlebarCenter')
    expect(styles).not.toContain('.appTitlebarTitle')
    expect(appChromeSource).not.toContain('className="appTitlebarTitle"')
    expect(styles).toContain('.appTitlebarControls')
    expect(styles.match(/\.documentChromeSurface \{[\s\S]+?\n\}/)?.[0] ?? '')
      .toContain('position: relative;')
    expect(styles.match(/\.appTitlebar \{[\s\S]+?\n\}/)?.[0] ?? '')
      .toContain('position: absolute;')
    expect(appSource).toContain('renderDocumentChromeSurface(')
    expect(appSource).toContain('documentPane={documentPane}')
    expect(titlebarButtonStyles).toContain('opacity: 0;')
    expect(titlebarButtonStyles).toContain('border: 0.5px solid transparent;')
    expect(titlebarButtonStyles).toContain('border-radius: 5px;')
    expect(styles).toContain(
      ".documentChromeSurface[data-titlebar-revealed='true'] .workspaceSidebarTopToggle"
    )
    expect(styles).toContain('.workspaceSidebarTopToggle:focus-visible')
    expect(styles).toContain(
      ".documentChromeSurface[data-titlebar-revealed='true'] .historyButton"
    )
    expect(styles).toContain(
      ".documentChromeSurface[data-titlebar-revealed='true'] .agentButton"
    )
    expect(styles).not.toContain(
      ".documentChromeSurface[data-titlebar-revealed='true'] .historyButton:not(:disabled)"
    )
    expect(styles).toContain(
      ".documentChromeSurface[data-titlebar-revealed='true'] .slidesModeButton"
    )
    expect(styles).toContain(
      ".documentChromeSurface[data-titlebar-revealed='true'] .modeButton"
    )
    expect(styles).toContain('.modeButton:focus-visible')
    expect(styles).not.toContain('.workspaceSidebarTopToggleIcon')
    expect(styles).toContain('.workspaceUnsavedDot')
    expect(styles).toContain('.workspaceGroupMeta')
    expect(styles).toContain('.workspaceGroupMetaDivider')
    expect(styles).toContain('.workspaceFolderItem')
    expect(styles).toContain('.editorShell')
  })

  test('renders Split with a draggable separator backed by persisted split view state', () => {
    const appSource = (readFileSync(paths.appPath, 'utf8') + readFileSync(paths.appSurfacePath, 'utf8'))
    const styles = readRendererStyles(paths)
    const splitLayoutSource = readFileSync(paths.splitLayoutPath, 'utf8')
    const splitSurfaceUiSource = readFileSync(paths.splitSurfaceUiPath, 'utf8')

    expect(appSource).toContain("from './split/surface-ui'")
    expect(appSource).toContain('<SplitSurface')
    expect(appSource).toContain('sourcePane={')
    expect(appSource).toContain('documentPane={')
    expect(splitSurfaceUiSource).toContain("from './layout'")
    expect(splitSurfaceUiSource).toContain('SPLIT_SOURCE_RATIO_STORAGE_KEY')
    expect(splitSurfaceUiSource).toContain('createSplitSourceRatioFromPointer')
    expect(splitSurfaceUiSource).toContain('parseStoredSplitSourceRatio')
    expect(splitSurfaceUiSource).toContain('serializeSplitSourceRatio')
    expect(splitSurfaceUiSource).toContain('splitSurfaceRef')
    expect(splitSurfaceUiSource).toContain('handleSplitResizePointerDown')
    expect(splitSurfaceUiSource).toContain('handleSplitResizeHandleKeyDown')
    expect(splitSurfaceUiSource).toContain('className="splitResizeHandle"')
    expect(splitSurfaceUiSource).toContain('role="separator"')
    expect(splitSurfaceUiSource).toContain('aria-orientation="vertical"')
    expect(splitSurfaceUiSource).toContain("'--split-source-ratio'")
    expect(splitSurfaceUiSource).toContain('localStorage.setItem')
    expect(splitLayoutSource).toContain('tylina.split.sourceRatio')
    expect(styles).toContain('grid-template-columns: minmax(0, calc(var(--split-source-ratio) * 100%)) 6px minmax(0, 1fr);')
    expect(styles).toContain('.splitResizeHandle')
    expect(styles).toContain('cursor: col-resize;')
  })

  test('keeps the incremental SVG root mounted during loading workspace switches', () => {
    const previewPaneSource = readFileSync(paths.previewPanePath, 'utf8')

    expect(previewPaneSource).toContain('const shouldMountIncrementalSvgRoot =')
    expect(previewPaneSource).toContain("previewKind === 'loading'")
    expect(previewPaneSource).toContain('{shouldMountIncrementalSvgRoot ? (')
  })

  test('shows a no-main workspace surface instead of stale document content while browsing folders', () => {
    const styles = readRendererStyles(paths)
    const appSource = (readFileSync(paths.appPath, 'utf8') + readFileSync(paths.appSurfacePath, 'utf8'))
    const workspaceUseSessionSource = readFileSync(paths.workspaceUseSessionPath, 'utf8')
    const workspaceSessionPersistenceSource = readFileSync(
      paths.workspaceSessionPersistencePath,
      'utf8'
    )
    const previewPaneSource = readFileSync(paths.previewPanePath, 'utf8')
    const previewOverlaysSource = readFileSync(paths.previewOverlaysPath, 'utf8')

    expect(appSource).toContain('const isBrowsingWorkspaceWithoutMain =')
    expect(workspaceUseSessionSource).toContain(
      'createBrowsingWorkspaceRecordFromPersistedWorkspaceSession'
    )
    expect(workspaceSessionPersistenceSource).toContain(
      'createPersistedWorkspaceSessionFromBrowsingWorkspaceRecord'
    )
    expect(appSource).toContain('WorkspaceNoMainDocumentSurface')
    expect(appSource).toContain("workspaceSessionSurfaceKind === 'workspace-empty' ? (")
    expect(previewPaneSource).toContain('WorkspaceNoMainDocumentSurface')
    expect(previewOverlaysSource).toContain('data-preview-kind="workspace-empty"')
    expect(previewOverlaysSource).toContain('data-testid="workspace-empty-document"')
    expect(previewOverlaysSource).toContain("t('workspace.noMainHint')")
    expect(styles).toContain('.workspaceEmptyDocument')
    expect(styles).toContain('.workspaceEmptyState')
  })
})
