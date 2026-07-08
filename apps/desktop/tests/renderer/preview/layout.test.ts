import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, test } from 'vitest'

const desktopRootPath = fileURLToPath(new URL('../../../', import.meta.url))
const rendererSrcPath = join(desktopRootPath, 'src/renderer/src')
const mainSrcPath = join(desktopRootPath, 'src/main')
const sharedSrcPath = join(desktopRootPath, 'src/shared')

const appPreferencesPath = join(rendererSrcPath, 'app/preferences.ts')
const documentKeyboardShortcutsPath = join(rendererSrcPath, 'document/keyboard-shortcuts.ts')
const documentInputBridgePath = join(rendererSrcPath, 'document/input-bridge.ts')
const previewPanePath = join(rendererSrcPath, 'document/preview-pane.tsx')
const previewGeometryPath = join(rendererSrcPath, 'preview/geometry.ts')
const stylesPath = join(rendererSrcPath, 'styles.css')
const appPath = join(rendererSrcPath, 'App.tsx')
const appChromePath = join(rendererSrcPath, 'app/chrome.tsx')
const sourcePaneUiPath = join(rendererSrcPath, 'source-editor/pane-ui.tsx')
const monacoSourceEditorUiPath = join(rendererSrcPath, 'source-editor/monaco/ui.tsx')
const monacoSourceEditorLanguageProvidersPath = join(
  rendererSrcPath,
  'source-editor/monaco/language-providers.ts'
)
const monacoSourceEditorLanguageFeaturesPath = join(
  rendererSrcPath,
  'source-editor/monaco/language-features.ts'
)
const monacoSourceEditorCompletionPath = join(
  rendererSrcPath,
  'source-editor/monaco/completion.ts'
)
const monacoTypstConfigPath = join(rendererSrcPath, 'source-editor/monaco/typst-config.ts')
const sourceLensUiPath = join(rendererSrcPath, 'source-lens/ui.tsx')
const sourceLensAppBridgePath = join(rendererSrcPath, 'source-lens/app-bridge.ts')
const sourceLensMonacoEditorUiPath = join(rendererSrcPath, 'source-lens/monaco/editor-ui.tsx')
const sourceLensMonacoLanguageProvidersPath = join(
  rendererSrcPath,
  'source-lens/monaco/language-providers.ts'
)
const workspaceSidebarUiPath = join(rendererSrcPath, 'workspace/sidebar-ui.tsx')
const splitLayoutPath = join(rendererSrcPath, 'split/layout.ts')
const splitSurfaceUiPath = join(rendererSrcPath, 'split/surface-ui.tsx')
const desktopPackagePath = join(desktopRootPath, 'package.json')
const mainIndexPath = join(mainSrcPath, 'index.ts')
const mainDocumentIntelligenceServicePath = join(
  mainSrcPath,
  'document-intelligence/service.ts'
)
const preloadIndexPath = join(desktopRootPath, 'src/preload/index.ts')
const rendererIndexPath = join(desktopRootPath, 'src/renderer/index.html')
const sharedDocumentIntelligencePath = join(sharedSrcPath, 'document-intelligence.ts')

describe('Typst preview layout CSS', () => {
  test('keeps rendered SVG pages flush with the viewport except page gaps', () => {
    const styles = readFileSync(stylesPath, 'utf8')
    const previewPaneSource = readFileSync(previewPanePath, 'utf8')
    const previewGeometrySource = readFileSync(previewGeometryPath, 'utf8')

    expect(styles).toMatch(
      /\.documentSurface\[data-preview-kind='typst'\] \{[\s\S]*padding: 0;/
    )
    expect(styles).toMatch(/\.typstPreviewStack \{[\s\S]*position: relative;[\s\S]*width: 100%;/)
    expect(styles).toMatch(/\.typstPage \{[\s\S]*position: absolute;/)
    expect(styles.match(/\.typstPage \{[^}]+\}/)?.[0] ?? '').not.toContain('z-index:')
    expect(styles).toMatch(/\.typstIncrementalSvgRoot \{[\s\S]*width: 100%;/)
    expect(previewPaneSource).toContain('createTypstPreviewDocumentSize(svgPages)')
    expect(previewPaneSource).toContain('createTypstPageOverlayStyle({')
    expect(previewGeometrySource).toContain('pageOffset.y + page.pageSize.height')
    expect(previewGeometrySource).toContain(
      'top: `${(pageOffset.y / documentSize.height) * 100}%`'
    )
    expect(styles).not.toContain('.typstPage:not(:last-child)')
    expect(styles).not.toContain('margin-bottom: calc(100% * var(--typst-page-gap-width-ratio, 0));')
    expect(styles).not.toContain(".typstPage:not(:last-child)::after")
    expect(styles).not.toContain('height: 8px;')
    expect(styles).not.toContain('max-width: calc(100vw - 32px);')
    expect(styles).not.toContain('width: 100vw;')
    expect(styles).not.toContain('margin: 0 auto 12px;')
  })

  test('keeps Electron remote debugging behind a dev-only environment switch', () => {
    const mainSource = readFileSync(mainIndexPath, 'utf8')

    expect(mainSource).toContain('TYLINA_ELECTRON_REMOTE_DEBUGGING_PORT')
    expect(mainSource).toContain("app.commandLine.appendSwitch('remote-debugging-port'")
    expect(mainSource).toContain('if (isDev && remoteDebuggingPort)')
  })

  test('allows source editor TextMate wasm without enabling general eval', () => {
    const rendererIndex = readFileSync(rendererIndexPath, 'utf8')

    expect(rendererIndex).toContain('Content-Security-Policy')
    expect(rendererIndex).toContain("script-src 'self' 'wasm-unsafe-eval'")
    expect(rendererIndex).toContain("img-src 'self' data: blob: https://packages.typst.org")
    expect(rendererIndex).not.toContain("'unsafe-eval'")
  })

  test('does not pin rendered Typst pages to their intrinsic point width', () => {
    const appSource = readFileSync(appPath, 'utf8')

    expect(appSource).not.toContain('style={{ width: page.pageSize.width }}')
  })

  test('keeps typst.ts semantic HTML layer out of the visible document rendering path', () => {
    const styles = readFileSync(stylesPath, 'utf8')

    expect(styles).toMatch(
      /\.typstIncrementalSvgRoot foreignObject \{[\s\S]*visibility: hidden;[\s\S]*pointer-events: none;[\s\S]*user-select: none;/
    )
    expect(styles).toMatch(
      /\.typstIncrementalSvgRoot foreignObject \* \{[\s\S]*visibility: hidden;[\s\S]*color: transparent;/
    )
    expect(styles).toMatch(
      /\.typstIncrementalSvgRoot \.typst-html-semantics \{[\s\S]*color: transparent;[\s\S]*pointer-events: none;[\s\S]*user-select: none;/
    )
    expect(styles).toMatch(
      /\.typstIncrementalSvgRoot \.typst-html-semantics span \{[\s\S]*color: transparent;[\s\S]*position: absolute;/
    )
    expect(styles).toMatch(
      /\.typstIncrementalSvgRoot \.typst-content-fallback \{[\s\S]*color: transparent;[\s\S]*background: transparent;/
    )
  })

  test('makes the provider-backed caret blink without a hard-coded height', () => {
    const styles = readFileSync(stylesPath, 'utf8')
    const sourceCaretRule = styles.match(/\.sourceCaret \{[^}]+\}/)?.[0] ?? ''

    expect(styles).toContain('animation: sourceCaretBlink 1.05s ease-in-out infinite;')
    expect(styles).toContain('@keyframes sourceCaretBlink')
    expect(sourceCaretRule).not.toContain('height: 20px;')
  })

  test('centers the provider-backed caret on the mapped insertion x coordinate', () => {
    const styles = readFileSync(stylesPath, 'utf8')
    const sourceCaretRule = styles.match(/\.sourceCaret \{[^}]+\}/)?.[0] ?? ''

    expect(sourceCaretRule).toContain('position: absolute;')
    expect(sourceCaretRule).toContain('width: 2px;')
    expect(sourceCaretRule).toContain('background: #ffffff;')
    expect(sourceCaretRule).toContain('mix-blend-mode: difference;')
    expect(sourceCaretRule).toContain('animation: sourceCaretBlink 1.05s ease-in-out infinite;')
    expect(sourceCaretRule).toContain('transform: translateX(-50%) scaleY(1.12);')
    expect(sourceCaretRule).toContain('transform-origin: center;')
    expect(styles).toContain('0%,\n  100% {\n    opacity: 1;')
    expect(styles).toContain('50% {\n    opacity: 0;')
  })

  test('renders provider-backed coarse source ranges as selection boxes, not fake carets', () => {
    const styles = readFileSync(stylesPath, 'utf8')
    const appSource = readFileSync(appPath, 'utf8')
    const previewPaneSource = readFileSync(previewPanePath, 'utf8')
    const sourcePaneUiSource = readFileSync(sourcePaneUiPath, 'utf8')
    const monacoSourceEditorUiSource = readFileSync(monacoSourceEditorUiPath, 'utf8')
    const monacoSourceEditorLanguageProvidersSource = readFileSync(
      monacoSourceEditorLanguageProvidersPath,
      'utf8'
    )
    const monacoTypstConfigSource = readFileSync(monacoTypstConfigPath, 'utf8')
    const sourceUi = `${appSource}\n${previewPaneSource}\n${sourcePaneUiSource}\n${monacoSourceEditorUiSource}\n${monacoSourceEditorLanguageProvidersSource}\n${monacoTypstConfigSource}`

    expect(appSource).toContain('applySelectedRenderedSelectionBoxes')
    expect(appSource).toContain('renderedSelectionBoxesForSourceRange')
    expect(appSource).not.toContain('createRenderedSelectionBoxes({')
    expect(previewPaneSource).toContain('sourceSelectionBox')
    expect(sourceUi).toContain('onSelectSourceRange')
    expect(sourceUi).toContain('onDidChangeCursorSelection')
    expect(appSource).not.toContain('collapseSourceRangeToStart')
    expect(styles).toContain('.sourceSelectionBox')
    expect(styles).toContain('background: rgba(37, 99, 235, 0.18);')
  })

  test('passes collapsed Document selections into Monaco source selections in Split mode', () => {
    const monacoSourceEditorUiSource = readFileSync(monacoSourceEditorUiPath, 'utf8')

    expect(monacoSourceEditorUiSource).toContain('applyMonacoSourceSelection')
    expect(monacoSourceEditorUiSource).toContain('createSourceEditorNativeSelection')
    expect(monacoSourceEditorUiSource).toContain('nativeSourceSelection')
    expect(monacoSourceEditorUiSource).not.toContain('editor.setSelection(selection)')
    expect(monacoSourceEditorUiSource).toContain('createMonacoSelectionFromSourceSelection')
  })

  test('renders inactive Source/Split active ranges as Monaco decorations, not active editor focus', () => {
    const styles = readFileSync(stylesPath, 'utf8')
    const monacoSourceEditorUiSource = readFileSync(monacoSourceEditorUiPath, 'utf8')

    expect(monacoSourceEditorUiSource).toContain('activeRangeDecorationsRef')
    expect(monacoSourceEditorUiSource).toContain('createDecorationsCollection')
    expect(monacoSourceEditorUiSource).toContain('applyMonacoActiveSourceRangeDecoration')
    expect(monacoSourceEditorUiSource).toContain('createMonacoActiveSourceRangeDecorations')
    expect(monacoSourceEditorUiSource).toContain("inlineClassName: 'tylinaActiveSourceRange'")
    expect(monacoSourceEditorUiSource).toContain("className: 'tylinaActiveSourceRangeLine'")
    expect(monacoSourceEditorUiSource).toContain("className: 'tylinaInactiveSourceCaret'")
    expect(monacoSourceEditorUiSource).toContain('showIfCollapsed: true')
    expect(monacoSourceEditorUiSource).toContain('activeRangeDecorations.clear()')
    expect(styles).toContain('.monacoSourceEditor .tylinaActiveSourceRange')
    expect(styles).toContain('.monacoSourceEditor .tylinaActiveSourceRangeLine')
    expect(styles).toContain('.monacoSourceEditor .tylinaInactiveSourceCaret')
    expect(styles).not.toContain('margin-left: -1px;')
  })

  test('routes document undo and redo shortcuts through shared editor history', () => {
    const appSource = readFileSync(appPath, 'utf8')

    expect(appSource).toContain('applyEditorHistoryUndo')
    expect(appSource).toContain('applyEditorHistoryRedo')
    expect(appSource).toContain('isUndoShortcut')
    expect(appSource).toContain('isRedoShortcut')
  })

  test('routes collapsed label triggers through the provider before editing source', () => {
    const appSource = readFileSync(appPath, 'utf8')

    expect(appSource).toContain('createLabelAttachTargetSourceLensDraft')
    expect(appSource).toContain('labelAttachTargetForSourceOffset')
    expect(appSource).toContain('resolveLabelAttachTrigger')
    expect(appSource).toContain("event.key === '<'")
    expect(appSource).toContain("applyDocumentTextInput(currentState, '<')")
  })

  test('exposes only Document and Split as user-facing mode toggle targets', () => {
    const appSource = readFileSync(appPath, 'utf8')
    const appChromeSource = readFileSync(appChromePath, 'utf8')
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
    const appSource = readFileSync(appPath, 'utf8')
    const appChromeSource = readFileSync(appChromePath, 'utf8')
    const appPreferencesSource = readFileSync(appPreferencesPath, 'utf8')
    const styles = readFileSync(stylesPath, 'utf8')
    const workspaceSidebarUiSource = readFileSync(workspaceSidebarUiPath, 'utf8')
    const titlebarButtonStyles =
      styles.match(/\.workspaceSidebarTopToggle,\n\.modeButton \{[\s\S]+?\n\}/)?.[0] ??
      ''

    expect(appSource).toContain("from './workspace/sidebar-ui'")
    expect(appSource).toContain("from './workspace/ui-model'")
    expect(appSource).toContain('createWorkspaceSidebarModel')
    expect(appSource).toContain('switchEditorWorkspaceMainFile')
    expect(appSource).toContain('workspaceSidebarModel')
    expect(appSource).toContain('createInitialWorkspaceSidebarCollapsedState')
    expect(appSource).toContain("from './app/chrome'")
    expect(appPreferencesSource).toContain('WORKSPACE_SIDEBAR_COLLAPSED_STORAGE_KEY')
    expect(appPreferencesSource).toContain('return true')
    expect(appPreferencesSource).toContain('window.localStorage.setItem(')
    expect(appPreferencesSource).toContain('String(isCollapsed)')
    expect(appSource).toContain("data-workspace-sidebar-collapsed={isWorkspaceSidebarCollapsed ? 'true' : 'false'}")
    expect(appChromeSource).toContain('workspaceSidebarTopToggle')
    expect(appChromeSource).not.toContain('workspaceSidebarTopToggleIcon')
    expect(appChromeSource).toContain("aria-label={isWorkspaceSidebarCollapsed ? 'Open workspaces' : 'Close workspaces'}")
    expect(appSource).toContain('<WorkspaceSidebar')
    expect(appSource).toContain('<AppTitlebar')
    expect(appSource).toContain('onRequestOpenItem')
    expect(appSource).toContain('openWorkspaceItem')
    expect(appSource).not.toContain('onRequestOpenFile')
    expect(appSource).not.toContain('onRequestOpenFolder')
    expect(appSource).toContain('onCreateDraft')
    expect(appChromeSource).toContain('appTitlebar')
    expect(appSource).toContain('createWindowDocumentTitle')
    expect(appSource).toContain('document.title = createWindowDocumentTitle(activeWorkspaceTitle)')
    expect(appSource).toContain('data-titlebar-revealed')
    expect(appSource).toContain('useAppTitlebarChrome')
    expect(appSource).toContain('handleAppPointerMove')
    expect(appChromeSource).toContain('isPointerNearAppTitlebar')
    expect(appChromeSource).toContain('titlebarRevealTimeoutRef')
    expect(appSource.indexOf('<AppTitlebar')).toBeLessThan(
      appSource.indexOf('{shouldShowCompileNotice')
    )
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
      "useState<WorkspaceSidebarView>(() => (canShowFiles ? 'files' : 'workspaces'))"
    )
    expect(workspaceSidebarUiSource).toContain("activeRecentEntry?.kind === 'workspace'")
    expect(workspaceSidebarUiSource).toContain("currentView === 'files' ? 'workspaces' : currentView")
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
    expect(workspaceSidebarUiSource).toContain('data-workspace-kind={workspace.kind}')
    expect(workspaceSidebarUiSource).toContain('data-active={workspace.isActive ?')
    expect(workspaceSidebarUiSource).toContain('workspaceSidebarRecent')
    expect(workspaceSidebarUiSource).toContain('workspaceSidebarHeader')
    expect(workspaceSidebarUiSource).toContain('workspaceSidebarTitle')
    expect(workspaceSidebarUiSource).not.toContain('workspaceSidebarFooterLabel')
    expect(workspaceSidebarUiSource).not.toContain('workspaceSidebarFooter')
    expect(workspaceSidebarUiSource).not.toContain('workspaceSidebarActions')
    expect(workspaceSidebarUiSource).not.toContain('workspaceActionIcon')
    expect(workspaceSidebarUiSource).not.toContain('Documents</span>')
    expect(workspaceSidebarUiSource).toContain("from '@tabler/icons-react'")
    expect(workspaceSidebarUiSource).toContain('data-workspace-action="open-item"')
    expect(workspaceSidebarUiSource).not.toContain('data-workspace-action="open-file"')
    expect(workspaceSidebarUiSource).not.toContain('data-workspace-action="open-folder"')
    expect(workspaceSidebarUiSource).toContain('data-workspace-action="new-draft"')
    expect(workspaceSidebarUiSource).not.toContain('data-workspace-action="new-draft-row"')
    expect(workspaceSidebarUiSource).toContain('model.recentEntries.map')
    expect(workspaceSidebarUiSource).toContain('workspaceRecentKind')
    expect(workspaceSidebarUiSource).toContain('workspaceRecentTitle')
    expect(workspaceSidebarUiSource).toContain('workspaceRecentPath')
    expect(workspaceSidebarUiSource).toContain('workspaceRecentSummary')
    expect(workspaceSidebarUiSource).toContain(
      'data-unsaved={workspace.hasUnsavedChanges ?'
    )
    expect(workspaceSidebarUiSource).toContain('workspaceGroupMeta')
    expect(workspaceSidebarUiSource).toContain('workspaceGroupMetaDivider')
    expect(workspaceSidebarUiSource).toContain('createWorkspaceGroupMetaLabel')
    expect(workspaceSidebarUiSource).toContain('workspaceCurrentHeader')
    expect(workspaceSidebarUiSource).toContain('workspaceCurrentTitle')
    expect(workspaceSidebarUiSource).toContain('workspace.sourceFileCount')
    expect(workspaceSidebarUiSource).toContain('workspace.resourceCount')
    expect(workspaceSidebarUiSource).toContain('workspace.treeItems.map')
    expect(workspaceSidebarUiSource).toContain("item.kind === 'folder'")
    expect(workspaceSidebarUiSource).toContain('className="workspaceFolderItem"')
    expect(workspaceSidebarUiSource).toContain('data-main={item.isMain ?')
    expect(workspaceSidebarUiSource).toContain('data-can-open-main={item.canOpenAsMain ?')
    expect(workspaceSidebarUiSource).toContain('onDoubleClick')
    expect(workspaceSidebarUiSource).toContain('item.canOpenAsMain')
    expect(workspaceSidebarUiSource).toContain('onSwitchMainFile(item.path)')
    expect(workspaceSidebarUiSource).not.toContain('setWorkspaceMainFile(')
    expect(styles).toContain('.workspaceSidebar')
    expect(styles).toContain(".app[data-workspace-sidebar-collapsed='false']")
    expect(styles).toContain('.workspaceSidebar[data-collapsed=\'true\']')
    expect(styles).toContain('display: none;')
    expect(styles).toContain('.workspaceSidebarTopToggle')
    expect(styles).toContain('.workspaceSidebarHeader')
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
    expect(styles).not.toContain('.workspaceSidebarFooter')
    expect(styles).not.toContain(".workspaceSidebar[data-chrome-revealed='true'] .workspaceSidebarFooter")
    expect(styles).not.toContain('.workspaceSidebar:focus-within .workspaceSidebarFooter')
    expect(styles).not.toContain('.workspaceSidebar:hover .workspaceSidebarFooter')
    expect(styles).not.toContain('.workspaceSidebarFooterButton')
    expect(styles).not.toContain('.workspaceSidebarFooterLabel')
    expect(styles).not.toContain('.workspaceOutlineEmpty')
    expect(styles).toContain('.appTitlebar')
    expect(styles).not.toContain('.appTitlebarCenter')
    expect(styles).not.toContain('.appTitlebarTitle')
    expect(appChromeSource).not.toContain('className="appTitlebarTitle"')
    expect(styles).toContain('.appTitlebarControls')
    expect(titlebarButtonStyles).toContain('opacity: 0;')
    expect(styles).toContain(".app[data-titlebar-revealed='true'] .workspaceSidebarTopToggle")
    expect(styles).toContain('.workspaceSidebarTopToggle:focus-visible')
    expect(styles).toContain(".app[data-titlebar-revealed='true'] .modeButton")
    expect(styles).toContain('.modeButton:focus-visible')
    expect(styles).not.toContain('.workspaceSidebarTopToggleIcon')
    expect(styles).toContain('.workspaceUnsavedDot')
    expect(styles).toContain('.workspaceGroupMeta')
    expect(styles).toContain('.workspaceGroupMetaDivider')
    expect(styles).toContain('.workspaceFolderItem')
    expect(styles).toContain('.editorShell')
  })

  test('renders Split with a draggable separator backed by persisted split view state', () => {
    const appSource = readFileSync(appPath, 'utf8')
    const styles = readFileSync(stylesPath, 'utf8')
    const splitLayoutSource = readFileSync(splitLayoutPath, 'utf8')
    const splitSurfaceUiSource = readFileSync(splitSurfaceUiPath, 'utf8')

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

  test('routes document expand and shrink selection through provider-backed selection ladder ranges', () => {
    const appSource = readFileSync(appPath, 'utf8')
    const documentKeyboardShortcutsSource = readFileSync(
      documentKeyboardShortcutsPath,
      'utf8'
    )

    expect(appSource).toContain('selectionLadderForSourceRange')
    expect(appSource).toContain('handleExpandSelection')
    expect(appSource).toContain('handleShrinkSelection')
    expect(appSource).toContain('applySelectionLadderExpansion')
    expect(appSource).toContain('applySelectionLadderShrink')
    expect(appSource).toContain('isExpandSelectionShortcut')
    expect(appSource).toContain('isShrinkSelectionShortcut')
    expect(documentKeyboardShortcutsSource).toContain(
      "event.shiftKey && isPrimaryModifier(event) && event.key === 'ArrowUp'"
    )
    expect(documentKeyboardShortcutsSource).toContain(
      "event.shiftKey && isPrimaryModifier(event) && event.key === 'ArrowDown'"
    )
    expect(appSource).toContain('pickNextSelectionLadderRange')
    expect(appSource).not.toContain('pickPreviousSelectionLadderRange')
    expect(appSource).not.toContain('source.indexOf(')
    expect(appSource).not.toContain(
      "event.altKey && !event.ctrlKey && !event.metaKey && event.key === 'ArrowUp'"
    )
  })

  test('keeps selected source ranges visible when Source or Split mode opens', () => {
    const monacoSourceEditorUiSource = readFileSync(monacoSourceEditorUiPath, 'utf8')

    expect(monacoSourceEditorUiSource).toContain('revealRangeInCenterIfOutsideViewport')
    expect(monacoSourceEditorUiSource).toContain('model.getPositionAt')
  })

  test('keeps the active Document caret, selection, or lens visible while navigating pages', () => {
    const previewPaneSource = readFileSync(previewPanePath, 'utf8')

    expect(previewPaneSource).toContain("from './scroll'")
    expect(previewPaneSource).toContain('createDocumentScrollAdjustment')
    expect(previewPaneSource).toContain('createDocumentScrollTargetFromClientRects')
    expect(previewPaneSource).toContain('queryDocumentScrollTargetRects')
    expect(previewPaneSource).toContain('documentSurface.scrollTo({')
    expect(previewPaneSource).toContain("behavior: 'auto'")
    expect(previewPaneSource).toContain('selectedRenderedPositions')
    expect(previewPaneSource).toContain('selectedRenderedSelectionBoxes')
    expect(previewPaneSource).toContain('sourceLensDraft')
  })

  test('renders SourcePane through a Monaco adapter instead of textarea mirror DOM', () => {
    const sourcePaneUiSource = readFileSync(sourcePaneUiPath, 'utf8')

    expect(sourcePaneUiSource).toContain('className="sourcePaneShell"')
    expect(sourcePaneUiSource).toContain('data-active={isActive ?')
    expect(sourcePaneUiSource).toContain('<MonacoSourceEditor')
    expect(sourcePaneUiSource).not.toContain('<textarea')
    expect(sourcePaneUiSource).not.toContain('sourcePaneMirror')
  })

  test('keeps SourcePane UI in an adapter file with source document identity attrs', () => {
    const appSource = readFileSync(appPath, 'utf8')
    const sourcePaneUiSource = readFileSync(sourcePaneUiPath, 'utf8')

    expect(appSource).toContain("from './source-editor/pane-ui'")
    expect(sourcePaneUiSource).toContain('sourceDocument: SourceEditorDocument')
    expect(sourcePaneUiSource).toContain('data-source-uri={sourceDocument.uri}')
    expect(sourcePaneUiSource).toContain('data-source-language={sourceDocument.languageId}')
    expect(sourcePaneUiSource).toContain('data-source-version={sourceDocument.version}')
  })

  test('uses Monaco as the SourcePane editor surface with source document model identity', () => {
    const sourcePaneUiSource = readFileSync(sourcePaneUiPath, 'utf8')
    const monacoSourceEditorUiSource = readFileSync(monacoSourceEditorUiPath, 'utf8')
    const monacoTypstConfigSource = readFileSync(monacoTypstConfigPath, 'utf8')
    const desktopPackage = readFileSync(desktopPackagePath, 'utf8')

    expect(desktopPackage).toContain('"monaco-editor"')
    expect(sourcePaneUiSource).toContain("from './monaco/ui'")
    expect(sourcePaneUiSource).toContain('<MonacoSourceEditor')
    expect(monacoSourceEditorUiSource).toContain("from 'monaco-editor/esm/vs/editor/editor.api.js'")
    expect(monacoTypstConfigSource).toContain("editor.worker?worker")
    expect(monacoSourceEditorUiSource).toContain('Uri.parse(sourceDocument.uri)')
    expect(monacoSourceEditorUiSource).toContain('editor.createModel')
    expect(monacoSourceEditorUiSource).toContain('model.setValue(source)')
    expect(monacoSourceEditorUiSource).toContain('onDidChangeModelContent')
    expect(monacoSourceEditorUiSource).toContain('onDidChangeCursorSelection')
    expect(monacoSourceEditorUiSource).toContain('runMonacoExternalSync')
  })

  test('keeps Monaco LSP providers mounted while the current source document is resyncing to Tinymist', () => {
    const appSource = readFileSync(appPath, 'utf8')
    const sourcePaneUiSource = readFileSync(sourcePaneUiPath, 'utf8')
    const monacoSourceEditorUiSource = readFileSync(monacoSourceEditorUiPath, 'utf8')
    const monacoSourceEditorLanguageProvidersSource = readFileSync(
      monacoSourceEditorLanguageProvidersPath,
      'utf8'
    )

    expect(appSource).toContain('syncedSourceEditorDocument')
    expect(appSource).toContain(
      'const syncedDocument = { uri: document.uri, version: document.version }'
    )
    expect(appSource).toContain('setSyncedSourceEditorDocument(syncedDocument)')
    expect(appSource).toContain('setSyncedSourceEditorDocument(null)')
    expect(appSource).toContain('isLanguageServiceDocumentSynced={')
    expect(appSource).toContain(
      'syncedSourceEditorDocument?.uri === sourcePaneState.document.uri'
    )
    expect(appSource).toContain(
      'syncedSourceEditorDocument.version === sourcePaneState.document.version'
    )
    expect(sourcePaneUiSource).toContain('isLanguageServiceDocumentSynced')
    expect(sourcePaneUiSource).toContain(
      'isLanguageServiceDocumentSynced={isLanguageServiceDocumentSynced}'
    )
    expect(monacoSourceEditorUiSource).toContain(
      'isLanguageServiceDocumentSynced: boolean'
    )
    expect(monacoSourceEditorUiSource).toContain('if (!languageServiceSession)')
    expect(monacoSourceEditorUiSource).toContain(
      '}, [languageServiceSession, sourceDocument.languageId])'
    )
    expect(monacoSourceEditorLanguageProvidersSource).toContain(
      'languageServiceSession.client.getState().openDocuments[sourceDocument.uri]'
    )
    expect(monacoSourceEditorUiSource).not.toContain(
      'if (!languageServiceSession || !isLanguageServiceDocumentSynced)'
    )
    expect(monacoSourceEditorUiSource).not.toContain(
      '[languageServiceSession, sourceDocument.languageId, isLanguageServiceDocumentSynced]'
    )
  })

  test('keeps Monaco source scrollbars thin and low-distraction', () => {
    const styles = readFileSync(stylesPath, 'utf8')
    const monacoSourceEditorUiSource = readFileSync(monacoSourceEditorUiPath, 'utf8')

    expect(monacoSourceEditorUiSource).toContain('scrollbar: {')
    expect(monacoSourceEditorUiSource).toContain('verticalScrollbarSize: 6')
    expect(monacoSourceEditorUiSource).toContain('horizontalScrollbarSize: 6')
    expect(monacoSourceEditorUiSource).toContain('verticalSliderSize: 6')
    expect(monacoSourceEditorUiSource).toContain('horizontalSliderSize: 6')
    expect(monacoSourceEditorUiSource).toContain('useShadows: false')
    expect(styles).toContain('.monacoSourceEditor .monaco-scrollable-element > .scrollbar')
    expect(styles).toContain('.monacoSourceEditor .monaco-scrollable-element > .scrollbar > .slider')
    expect(styles).toContain('background: rgba(15, 23, 42, 0.16);')
    expect(styles).toContain('background: rgba(15, 23, 42, 0.28);')
  })

  test('keeps Source pane inlay hints hidden until their refresh behavior is stable', () => {
    const monacoSourceEditorUiSource = readFileSync(monacoSourceEditorUiPath, 'utf8')

    expect(monacoSourceEditorUiSource).toContain("inlayHints: { enabled: 'off' }")
  })

  test('emits Source pane selection changes from Monaco cursor selection updates', () => {
    const monacoSourceEditorUiSource = readFileSync(monacoSourceEditorUiPath, 'utf8')

    expect(monacoSourceEditorUiSource).toContain('onDidChangeCursorSelection')
    expect(monacoSourceEditorUiSource).toContain('if (applyingExternalChangeRef.current)')
    expect(monacoSourceEditorUiSource).toContain('createSourceSelectionFromMonacoSelection')
    expect(monacoSourceEditorUiSource).toContain('model.getOffsetAt')
  })

  test('renders LSP diagnostics as Monaco markers without a persistent diagnostics panel', () => {
    const appSource = readFileSync(appPath, 'utf8')
    const sourcePaneUiSource = readFileSync(sourcePaneUiPath, 'utf8')
    const monacoSourceEditorUiSource = readFileSync(monacoSourceEditorUiPath, 'utf8')
    const monacoSourceEditorLanguageProvidersSource = readFileSync(
      monacoSourceEditorLanguageProvidersPath,
      'utf8'
    )
    const monacoTypstConfigSource = readFileSync(monacoTypstConfigPath, 'utf8')
    const sourceUi = `${appSource}\n${sourcePaneUiSource}\n${monacoSourceEditorUiSource}\n${monacoTypstConfigSource}`

    expect(appSource).toContain('sourceEditorDiagnosticMarkers')
    expect(appSource).toContain('onDiagnosticMarkers: setSourceEditorDiagnosticMarkers')
    expect(sourceUi).toContain('diagnosticMarkers={sourceEditorDiagnosticMarkers}')
    expect(sourcePaneUiSource).toContain('diagnosticMarkers: SourceEditorDiagnosticMarker[]')
    expect(monacoSourceEditorUiSource).toContain('diagnosticMarkers: SourceEditorDiagnosticMarker[]')
    expect(monacoSourceEditorUiSource).toContain('monaco.editor.setModelMarkers')
    expect(monacoSourceEditorUiSource).toContain("SOURCE_EDITOR_DIAGNOSTIC_MARKER_OWNER")
    expect(sourceUi).not.toContain('diagnosticsPanel')
    expect(sourceUi).not.toContain('diagnosticsStatus')
  })

  test('registers Monaco completion, hover, signature help, document highlight/link, folding range, color, inlay hint, rename, formatting, code action, selection range, and semantic token providers against the LSP session', () => {
    const appSource = readFileSync(appPath, 'utf8')
    const sourcePaneUiSource = readFileSync(sourcePaneUiPath, 'utf8')
    const monacoSourceEditorUiSource = readFileSync(monacoSourceEditorUiPath, 'utf8')
    const monacoSourceEditorLanguageProvidersSource = readFileSync(
      monacoSourceEditorLanguageProvidersPath,
      'utf8'
    )
    const monacoTypstConfigSource = readFileSync(monacoTypstConfigPath, 'utf8')
    const sourceUi = `${appSource}\n${sourcePaneUiSource}\n${monacoSourceEditorUiSource}\n${monacoSourceEditorLanguageProvidersSource}\n${monacoTypstConfigSource}`

    expect(appSource).toContain('sourceEditorLanguageServiceSession')
    expect(sourceUi).toContain('languageServiceSession={sourceEditorLanguageServiceSession}')
    expect(sourcePaneUiSource).toContain(
      'languageServiceSession: SourceEditorLanguageServiceSession | null'
    )
    expect(monacoSourceEditorUiSource).toContain(
      'languageServiceSession: SourceEditorLanguageServiceSession | null'
    )
    expect(monacoSourceEditorUiSource).toContain(
      'registerMonacoSourceEditorLanguageProviders'
    )
    expect(monacoSourceEditorUiSource).not.toContain('registerCompletionItemProvider')
    expect(monacoSourceEditorLanguageProvidersSource).toContain(
      'registerCompletionItemProvider'
    )
    expect(monacoSourceEditorLanguageProvidersSource).toContain(
      'createSourceEditorCompletionContextFromMonaco'
    )
    expect(monacoSourceEditorLanguageProvidersSource).toContain('registerHoverProvider')
    expect(monacoSourceEditorLanguageProvidersSource).toContain(
      'createMonacoDiagnosticHoverContents'
    )
    expect(monacoSourceEditorLanguageProvidersSource).toContain(
      'registerSignatureHelpProvider'
    )
    expect(monacoSourceEditorLanguageProvidersSource).toContain(
      'registerDocumentHighlightProvider'
    )
    expect(monacoSourceEditorLanguageProvidersSource).toContain('registerLinkProvider')
    expect(monacoSourceEditorLanguageProvidersSource).toContain('registerFoldingRangeProvider')
    expect(monacoSourceEditorLanguageProvidersSource).toContain('registerColorProvider')
    expect(monacoSourceEditorLanguageProvidersSource).toContain('registerInlayHintsProvider')
    expect(monacoSourceEditorLanguageProvidersSource).toContain('registerDefinitionProvider')
    expect(monacoSourceEditorLanguageProvidersSource).toContain('registerReferenceProvider')
    expect(monacoSourceEditorLanguageProvidersSource).toContain(
      'registerDocumentSymbolProvider'
    )
    expect(monacoSourceEditorLanguageProvidersSource).toContain(
      'registerSelectionRangeProvider'
    )
    expect(monacoSourceEditorLanguageProvidersSource).toContain('registerRenameProvider')
    expect(monacoSourceEditorLanguageProvidersSource).toContain('resolveRenameLocation')
    expect(monacoSourceEditorLanguageProvidersSource).toContain(
      'registerDocumentFormattingEditProvider'
    )
    expect(monacoSourceEditorLanguageProvidersSource).toContain(
      'registerDocumentRangeFormattingEditProvider'
    )
    expect(monacoSourceEditorLanguageProvidersSource).toContain('registerCodeActionProvider')
    expect(monacoSourceEditorLanguageProvidersSource).toContain(
      'registerDocumentSemanticTokensProvider'
    )
    expect(monacoSourceEditorLanguageProvidersSource).toContain('requestCompletion')
    expect(monacoSourceEditorLanguageProvidersSource).toContain('resolveCompletionItem')
    expect(monacoSourceEditorLanguageProvidersSource).toContain('requestCompletionItemResolve')
    expect(monacoSourceEditorLanguageProvidersSource).toContain(
      '!languageServiceSession.supportsCompletionItemResolve()'
    )
    expect(monacoSourceEditorLanguageProvidersSource).toContain('getMonacoCompletionLspItem')
    expect(monacoSourceEditorLanguageProvidersSource).toContain(
      'resolveMonacoCompletionSuggestion'
    )
    expect(monacoSourceEditorLanguageProvidersSource).toContain('requestHover')
    expect(monacoSourceEditorLanguageProvidersSource).toContain('requestSignatureHelp')
    expect(monacoSourceEditorLanguageProvidersSource).toContain('requestDocumentHighlights')
    expect(monacoSourceEditorLanguageProvidersSource).toContain('requestDocumentLinks')
    expect(monacoSourceEditorLanguageProvidersSource).toContain('requestFoldingRanges')
    expect(monacoSourceEditorLanguageProvidersSource).toContain('requestDocumentColors')
    expect(monacoSourceEditorLanguageProvidersSource).toContain('requestColorPresentations')
    expect(monacoSourceEditorLanguageProvidersSource).toContain('requestInlayHints')
    expect(monacoSourceEditorLanguageProvidersSource).toContain('resolveInlayHint')
    expect(monacoSourceEditorLanguageProvidersSource).toContain('requestInlayHintResolve')
    expect(monacoSourceEditorLanguageProvidersSource).toContain('createMonacoInlayHintCache')
    expect(monacoSourceEditorLanguageProvidersSource).toContain('inlayHintsCache.restore')
    expect(monacoSourceEditorLanguageProvidersSource).toContain('inlayHintsCache.remember')
    expect(monacoSourceEditorLanguageProvidersSource).toContain('requestDefinition')
    expect(monacoSourceEditorLanguageProvidersSource).toContain('requestReferences')
    expect(monacoSourceEditorLanguageProvidersSource).toContain('requestDocumentSymbols')
    expect(monacoSourceEditorLanguageProvidersSource).toContain('requestSelectionRanges')
    expect(monacoSourceEditorLanguageProvidersSource).toContain('requestPrepareRename')
    expect(monacoSourceEditorLanguageProvidersSource).toContain('requestRename')
    expect(monacoSourceEditorLanguageProvidersSource).toContain('requestFormatting')
    expect(monacoSourceEditorLanguageProvidersSource).toContain('requestRangeFormatting')
    expect(monacoSourceEditorLanguageProvidersSource).toContain('requestCodeActions')
    expect(monacoSourceEditorLanguageProvidersSource).toContain('resolveCodeAction')
    expect(monacoSourceEditorLanguageProvidersSource).toContain('requestCodeActionResolve')
    expect(monacoSourceEditorLanguageProvidersSource).toContain('requestSemanticTokens')
    expect(monacoSourceEditorLanguageProvidersSource).toContain(
      'requestSemanticTokensFullDelta'
    )
    expect(monacoTypstConfigSource).toContain('TINYMIST_COMPLETION_TRIGGER_CHARACTERS')
    expect(monacoTypstConfigSource).toContain("'#'")
    expect(monacoTypstConfigSource).toContain("'@'")
    expect(monacoSourceEditorLanguageProvidersSource).toContain(
      'triggerCharacters: TINYMIST_COMPLETION_TRIGGER_CHARACTERS'
    )
    expect(monacoSourceEditorLanguageProvidersSource).toContain(
      'monaco.languages.CompletionTriggerKind.Invoke'
    )
    expect(monacoSourceEditorLanguageProvidersSource).toContain('triggerKind: 1')
    expect(monacoSourceEditorLanguageProvidersSource).toContain('triggerKind: 2')
    expect(monacoSourceEditorLanguageProvidersSource).toContain('triggerKind: 3')
    expect(monacoTypstConfigSource).toContain('TINYMIST_SIGNATURE_HELP_TRIGGER_CHARACTERS')
    expect(monacoSourceEditorLanguageProvidersSource).toContain(
      'signatureHelpTriggerCharacters: TINYMIST_SIGNATURE_HELP_TRIGGER_CHARACTERS'
    )
    expect(monacoSourceEditorLanguageProvidersSource).toContain('completionItemInsertTextRules')
    expect(monacoSourceEditorLanguageProvidersSource).toContain(
      'CompletionItemInsertTextRule.InsertAsSnippet'
    )
    expect(sourceUi).not.toContain('fakeCompletion')
    expect(sourceUi).not.toContain('fakeHover')
    expect(sourceUi).not.toContain('fakeCodeAction')
    expect(sourceUi).not.toContain('fakeSemantic')
  })

  test('keeps Tinymist completion mapping in its own source and lens module', () => {
    const monacoSourceEditorLanguageFeaturesSource = readFileSync(
      monacoSourceEditorLanguageFeaturesPath,
      'utf8'
    )
    const monacoSourceEditorCompletionSource = readFileSync(
      monacoSourceEditorCompletionPath,
      'utf8'
    )
    const monacoSourceEditorLanguageProvidersSource = readFileSync(
      monacoSourceEditorLanguageProvidersPath,
      'utf8'
    )
    const sourceLensMonacoLanguageProvidersSource = readFileSync(
      sourceLensMonacoLanguageProvidersPath,
      'utf8'
    )

    expect(monacoSourceEditorCompletionSource).toContain('createMonacoCompletionList')
    expect(monacoSourceEditorCompletionSource).toContain(
      'SOURCE_EDITOR_LSP_COMPLETION_ITEM'
    )
    expect(monacoSourceEditorLanguageFeaturesSource).not.toContain(
      'SOURCE_EDITOR_LSP_COMPLETION_ITEM'
    )
    expect(monacoSourceEditorLanguageProvidersSource).toContain("from './completion'")
    expect(sourceLensMonacoLanguageProvidersSource).toContain(
      "from '../../source-editor/monaco/completion'"
    )
  })

  test('makes Monaco Source editor readable while keeping completions and semantic tokens provider-backed', () => {
    const monacoSourceEditorUiSource = readFileSync(monacoSourceEditorUiPath, 'utf8')
    const monacoTypstConfigSource = readFileSync(monacoTypstConfigPath, 'utf8')

    expect(monacoTypstConfigSource).toContain('TYLINA_TYPST_MONACO_THEME')
    expect(monacoTypstConfigSource).toContain(
      "monaco-editor/esm/vs/editor/editor.all.js"
    )
    expect(monacoTypstConfigSource).toContain('monaco.editor.defineTheme')
    expect(monacoTypstConfigSource).toContain('monaco.editor.setTheme(TYLINA_TYPST_MONACO_THEME)')
    expect(monacoTypstConfigSource).toContain('monaco.languages.setTokensProvider')
    expect(monacoTypstConfigSource).toContain('createTinymistTextMateTokensProvider')
    expect(monacoTypstConfigSource).toContain('loadTinymistOnigurumaWasm')
    expect(monacoTypstConfigSource).toContain(
      "tinymist-assets/out/typst.tmLanguage.json?raw"
    )
    expect(monacoTypstConfigSource).toContain(
      "vscode-oniguruma/release/onig.wasm?url"
    )
    expect(monacoSourceEditorUiSource).toContain('theme: TYLINA_TYPST_MONACO_THEME')
    expect(monacoSourceEditorUiSource).toContain("'semanticHighlighting.enabled': true")
    expect(monacoSourceEditorUiSource).toContain("wordBasedSuggestions: 'off'")
    expect(monacoSourceEditorUiSource).toContain("wordWrap: 'on'")
    expect(monacoSourceEditorUiSource).toContain('suggestOnTriggerCharacters: true')
    expect(monacoSourceEditorUiSource).toContain('quickSuggestions:')
    expect(monacoTypstConfigSource).not.toContain('setMonarchTokensProvider')
    expect(monacoTypstConfigSource).not.toContain('createTypstMonarchTokenizer')
    expect(monacoSourceEditorUiSource).not.toContain('wordBasedSuggestions: true')
    expect(monacoSourceEditorUiSource).not.toContain("wordWrap: 'off'")
  })

  test('keeps Monaco language feature providers mounted during LSP document resync', () => {
    const monacoSourceEditorUiSource = readFileSync(monacoSourceEditorUiPath, 'utf8')

    expect(monacoSourceEditorUiSource).not.toContain(
      'if (!languageServiceSession || !isLanguageServiceDocumentSynced)'
    )
    expect(monacoSourceEditorUiSource).not.toContain(
      'sourceDocument.languageId, isLanguageServiceDocumentSynced'
    )
    expect(monacoSourceEditorUiSource).toContain('}, [languageServiceSession, sourceDocument.languageId])')
  })

  test('uses Monaco and Tinymist context for source lens editing', () => {
    const appSource = readFileSync(appPath, 'utf8')
    const previewPaneSource = readFileSync(previewPanePath, 'utf8')
    const sourceLensUiSource = readFileSync(sourceLensUiPath, 'utf8')
    const sourceLensMonacoEditorUiSource = readFileSync(
      sourceLensMonacoEditorUiPath,
      'utf8'
    )
    const sourceLensMonacoLanguageProvidersSource = readFileSync(
      sourceLensMonacoLanguageProvidersPath,
      'utf8'
    )
    const sourceLensMonacoSource = `${sourceLensMonacoEditorUiSource}\n${sourceLensMonacoLanguageProvidersSource}`

    expect(appSource).toContain('createSourceLensLanguageContext')
    expect(appSource).toContain('sourceLensLanguageContext')
    expect(sourceLensUiSource).toContain('SourceLensMonacoEditor')
    expect(previewPaneSource).toContain('triggerKind={sourceLensDraft.triggerKind}')
    expect(sourceLensUiSource).toContain('shouldAutoTriggerSourceLensSuggest')
    expect(sourceLensMonacoEditorUiSource).toContain('autoTriggerSuggest')
    expect(sourceLensMonacoEditorUiSource).toContain('isLanguageServiceDocumentSynced')
    expect(sourceLensMonacoEditorUiSource).toContain('editor.action.triggerSuggest')
    expect(sourceLensMonacoEditorUiSource).toContain('!isLanguageServiceDocumentSynced')
    expect(sourceLensMonacoEditorUiSource).toContain('isMonacoSuggestWidgetVisible')
    expect(sourceLensMonacoEditorUiSource).toContain('hideSourceLensMonacoOverlayWidgets')
    expect(sourceLensMonacoEditorUiSource).toContain('hideSuggestWidget')
    expect(sourceLensMonacoEditorUiSource).toContain('editor.action.hideHover')
    expect(sourceLensMonacoEditorUiSource).not.toContain(
      "if (key === 'Enter' && isMonacoSuggestWidgetVisible())"
    )
    expect(sourceLensMonacoEditorUiSource).not.toContain('acceptSelectedSuggestion')
    expect(sourceLensMonacoEditorUiSource).toContain('configureMonaco')
    expect(sourceLensMonacoEditorUiSource).toContain(
      'registerSourceLensMonacoLanguageProviders'
    )
    expect(sourceLensMonacoEditorUiSource).toContain(
      'TYLINA_SOURCE_LENS_TYPST_LANGUAGE_ID'
    )
    expect(sourceLensMonacoLanguageProvidersSource).toContain('languageId')
    expect(sourceLensMonacoLanguageProvidersSource).toContain(
      'registerCompletionItemProvider(languageId'
    )
    expect(sourceLensMonacoLanguageProvidersSource).toContain(
      'registerDocumentSemanticTokensProvider(languageId'
    )
    expect(sourceLensMonacoLanguageProvidersSource).not.toContain(
      "registerCompletionItemProvider('typst'"
    )
    expect(sourceLensMonacoLanguageProvidersSource).not.toContain(
      "registerDocumentSemanticTokensProvider('typst'"
    )
    expect(sourceLensMonacoSource).toContain('localizeSourceLensCompletionResponse')
    expect(sourceLensMonacoSource).toContain('requestCompletion')
    expect(sourceLensMonacoSource).toContain('resolveCompletionItem')
    expect(sourceLensMonacoSource).toContain('requestCompletionItemResolve')
    expect(sourceLensMonacoSource).toContain(
      '!session.supportsCompletionItemResolve()'
    )
    expect(sourceLensMonacoSource).toContain('getMonacoCompletionLspItem')
    expect(sourceLensMonacoSource).toContain('resolveMonacoCompletionSuggestion')
    expect(sourceLensMonacoSource).toContain('registerHoverProvider')
    expect(sourceLensMonacoSource).toContain('requestHover')
    expect(sourceLensMonacoSource).toContain('registerSignatureHelpProvider')
    expect(sourceLensMonacoSource).toContain('requestSignatureHelp')
    expect(sourceLensMonacoSource).toContain('registerDocumentHighlightProvider')
    expect(sourceLensMonacoSource).toContain('requestDocumentHighlights')
    expect(sourceLensMonacoSource).toContain(
      'localizeSourceLensDocumentHighlightsResponse'
    )
    expect(sourceLensMonacoSource).toContain('registerLinkProvider')
    expect(sourceLensMonacoSource).toContain('requestDocumentLinks')
    expect(sourceLensMonacoSource).toContain('localizeSourceLensDocumentLinksResponse')
    expect(sourceLensMonacoSource).toContain('registerColorProvider')
    expect(sourceLensMonacoSource).toContain('requestDocumentColors')
    expect(sourceLensMonacoSource).toContain('localizeSourceLensDocumentColorsResponse')
    expect(sourceLensMonacoSource).toContain('requestColorPresentations')
    expect(sourceLensMonacoSource).toContain('localizeSourceLensColorPresentationsResponse')
    expect(sourceLensMonacoSource).toContain('registerDocumentFormattingEditProvider')
    expect(sourceLensMonacoSource).toContain('registerDocumentRangeFormattingEditProvider')
    expect(sourceLensMonacoSource).toContain('requestRangeFormatting')
    expect(sourceLensMonacoSource).toContain('localizeSourceLensTextEditsResponse')
    expect(sourceLensMonacoSource).toContain('createMonacoTextEdits')
    expect(sourceLensMonacoSource).toContain('registerCodeActionProvider')
    expect(sourceLensMonacoSource).toContain('requestCodeActions')
    expect(sourceLensMonacoSource).toContain('resolveCodeAction')
    expect(sourceLensMonacoSource).toContain('requestCodeActionResolve')
    expect(sourceLensMonacoSource).toContain('localizeSourceLensCodeActionsResponse')
    expect(sourceLensMonacoSource).toContain('createMonacoCodeActionList')
    expect(sourceLensMonacoSource).toContain('registerDefinitionProvider')
    expect(sourceLensMonacoSource).toContain('requestDefinition')
    expect(sourceLensMonacoSource).toContain('localizeSourceLensDefinitionResponse')
    expect(sourceLensMonacoSource).toContain('createMonacoDefinitionLinks')
    expect(sourceLensMonacoSource).toContain('registerReferenceProvider')
    expect(sourceLensMonacoSource).toContain('requestReferences')
    expect(sourceLensMonacoSource).toContain('localizeSourceLensReferenceLocationsResponse')
    expect(sourceLensMonacoSource).toContain('createMonacoReferenceLocations')
    expect(sourceLensMonacoSource).toContain('registerDocumentSymbolProvider')
    expect(sourceLensMonacoSource).toContain('requestDocumentSymbols')
    expect(sourceLensMonacoSource).toContain('localizeSourceLensDocumentSymbolsResponse')
    expect(sourceLensMonacoSource).toContain('createMonacoDocumentSymbols')
    expect(sourceLensMonacoSource).toContain('registerRenameProvider')
    expect(sourceLensMonacoSource).toContain('requestPrepareRename')
    expect(sourceLensMonacoSource).toContain('requestRename')
    expect(sourceLensMonacoSource).toContain('localizeSourceLensPrepareRenameResponse')
    expect(sourceLensMonacoSource).toContain('localizeSourceLensRenameWorkspaceEdit')
    expect(sourceLensMonacoSource).toContain('createMonacoPrepareRename')
    expect(sourceLensMonacoSource).toContain('createMonacoWorkspaceEdit')
    expect(sourceLensMonacoSource).toContain('registerSelectionRangeProvider')
    expect(sourceLensMonacoSource).toContain('requestSelectionRanges')
    expect(sourceLensMonacoSource).toContain('localizeSourceLensSelectionRangesResponse')
    expect(sourceLensMonacoSource).toContain('createMonacoSelectionRanges')
    expect(sourceLensMonacoSource).toContain('registerInlayHintsProvider')
    expect(sourceLensMonacoSource).toContain('requestInlayHints')
    expect(sourceLensMonacoSource).toContain('resolveInlayHint')
    expect(sourceLensMonacoSource).toContain('requestInlayHintResolve')
    expect(sourceLensMonacoSource).toContain('createMonacoInlayHintCache')
    expect(sourceLensMonacoSource).toContain('inlayHintsCache.restore')
    expect(sourceLensMonacoSource).toContain('inlayHintsCache.remember')
    expect(sourceLensMonacoSource).toContain('createSourceLensInlayHintCacheScope')
    expect(sourceLensMonacoSource).toContain('localizeSourceLensInlayHintsResponse')
    expect(sourceLensMonacoSource).toContain('createMonacoDiagnosticMarkerData')
    expect(sourceLensMonacoSource).toContain('localizeSourceLensDiagnosticMarkers')
    expect(sourceLensMonacoSource).toContain(
      'registerDocumentSemanticTokensProvider'
    )
    expect(sourceLensMonacoSource).toContain('requestSemanticTokens')
    expect(sourceLensMonacoSource).toContain('requestSemanticTokensFullDelta')
    expect(sourceLensMonacoSource).toContain('applySemanticTokenDeltaResponse')
    expect(sourceLensMonacoSource).toContain(
      'localizeSourceLensSemanticTokensResponse'
    )
    expect(sourceLensMonacoSource).toContain('createMonacoSemanticTokens')
    expect(appSource).toContain('sourceEditorDiagnosticMarkers={sourceEditorDiagnosticMarkers}')
    expect(sourceLensMonacoSource).toContain(
      'TINYMIST_COMPLETION_TRIGGER_CHARACTERS'
    )
    expect(sourceLensMonacoSource).toContain(
      'TINYMIST_SIGNATURE_HELP_TRIGGER_CHARACTERS'
    )
    expect(sourceLensMonacoEditorUiSource).toContain('fixedOverflowWidgets: true')
    expect(sourceLensMonacoEditorUiSource).toContain("lineNumbers: 'off'")
  })

  test('wires Source/Split editor documents to the preload LSP session without starting it in Document-only', () => {
    const appSource = readFileSync(appPath, 'utf8')

    expect(appSource).toContain("from './source-editor/language-service/session'")
    expect(appSource).toContain('window.tylina?.sourceEditorLanguageService')
    expect(appSource).toContain('createSourceEditorLanguageServiceSession')
    expect(appSource).toContain("editorState.mode === 'document'")
    expect(appSource).toContain('closeWorkspaceDocuments()')
    expect(appSource).toContain('session.syncDocument')
    expect(appSource).toContain('workspace: editorState.workspace')
    expect(appSource).toContain(
      'const document = sourceLensLanguageContext?.document ?? sourcePaneState.document'
    )
    expect(appSource).toContain('document')
  })

  test('renders source lens as an overlay backed by a temporary preview draft', () => {
    const styles = readFileSync(stylesPath, 'utf8')
    const appSource = readFileSync(appPath, 'utf8')
    const previewPaneSource = readFileSync(previewPanePath, 'utf8')
    const sourceLensAppBridgeSource = readFileSync(sourceLensAppBridgePath, 'utf8')
    const sourceLensUiSource = readFileSync(sourceLensUiPath, 'utf8')
    const sourceLensMonacoEditorUiSource = readFileSync(
      sourceLensMonacoEditorUiPath,
      'utf8'
    )
    const lensSource = `${appSource}\n${sourceLensAppBridgeSource}\n${previewPaneSource}\n${sourceLensUiSource}\n${sourceLensMonacoEditorUiSource}`

    expect(appSource).toContain('sourceLensDraft')
    expect(appSource).toContain('handleOpenSourceLens')
    expect(appSource).toContain('handleChangeSourceLensDraft')
    expect(appSource).toContain('handleCommitSourceLens')
    expect(appSource).toContain('handleCancelSourceLens')
    expect(appSource).toContain('applySourceLensPreviewDraft')
    expect(appSource).toContain('commitSourceLensPreviewDraft')
    expect(appSource).toContain('cancelSourceLensPreviewDraft')
    expect(appSource).toContain('applyDocumentInsertLineBelow')
    expect(appSource).toContain('isDocumentInsertLineBelowShortcut')
    expect(appSource).toContain('createSourceLensTriggerDraftForKey')
    expect(sourceLensAppBridgeSource).toContain('createInlineMathTriggerSourceLensDraft')
    expect(sourceLensAppBridgeSource).toContain('createCodeTriggerSourceLensDraft')
    expect(sourceLensAppBridgeSource).toContain('createReferenceTriggerSourceLensDraft')
    expect(appSource).toContain('createDocumentTargetSourceLensDraft')
    expect(appSource).toContain('createLabelTriggerSourceLensDraft')
    expect(previewPaneSource).toContain("from '../source-lens/ui'")
    expect(sourceLensAppBridgeSource).toContain("key === '$'")
    expect(sourceLensAppBridgeSource).toContain("key === '#'")
    expect(sourceLensAppBridgeSource).toContain("key === '@'")
    expect(appSource.indexOf('isPendingAnchoredSourceLensTriggerKey(event.key)')).toBeLessThan(
      appSource.indexOf('applyDocumentTextInput(currentState, event.key)')
    )
    expect(appSource.indexOf("event.key === '<'")).toBeLessThan(
      appSource.indexOf('applyDocumentTextInput(currentState, event.key)')
    )
    expect(appSource.indexOf('isDocumentInsertLineBelowShortcut(event)')).toBeLessThan(
      appSource.indexOf('event.altKey ||')
    )
    expect(previewPaneSource).toContain('initialSelection={sourceLensDraft.initialSelection}')
    expect(sourceLensMonacoEditorUiSource).toContain('applySourceLensTextInput')
    expect(sourceLensMonacoEditorUiSource).toContain('createSourceLensEnterKeyIntent')
    expect(sourceLensMonacoEditorUiSource).toContain("sourceLensEnterIntent === 'insert-newline'")
    expect(sourceLensMonacoEditorUiSource).toContain("sourceLensEnterIntent === 'commit'")
    expect(sourceLensMonacoEditorUiSource).toContain('onRequestFinishRef.current()')
    expect(sourceLensMonacoEditorUiSource).toContain('browserEvent.stopPropagation()')
    expect(sourceLensUiSource).toContain('onKeyDown={(event) => event.stopPropagation()}')
    expect(sourceLensMonacoEditorUiSource).not.toContain('canCommitRef')
    expect(sourceLensMonacoEditorUiSource).not.toContain('onCommitRef')
    expect(sourceLensUiSource).not.toContain('commitOnEnter')
    expect(sourceLensUiSource).not.toContain(
      "(event.metaKey || event.ctrlKey) && event.key === 'Enter'"
    )
    expect(previewPaneSource).toContain('sourceLensDraft ? [] : selectedRenderedPositions')
    expect(lensSource).toContain('data-testid="source-lens-button"')
    expect(lensSource).toContain('data-testid="source-lens"')
    expect(lensSource).not.toContain('data-testid="source-lens-error"')
    expect(lensSource).toContain('createSourceLensEditorLayout')
    expect(lensSource).toContain('getBoundingClientRect()')
    expect(lensSource).toContain('documentViewportRect')
    expect(previewPaneSource).toContain('createSourceLensAvoidanceBoxes')
    expect(lensSource).toContain('actionRailSize')
    expect(lensSource).toContain('new ResizeObserver(scheduleMeasure)')
    expect(lensSource).toContain('<SourceLensMonacoEditor')
    expect(lensSource).toContain('opacity: sourceLensLayout ? undefined : 0')
    expect(lensSource).toContain("pointerEvents: sourceLensLayout ? undefined : 'none'")
    expect(lensSource).toContain(
      'sourceLensLayout?.verticalPlacement ?? anchor.verticalPlacement'
    )
    expect(appSource).toContain("editorState.pendingSourcePatch?.kind === 'source-lens-preview'")
    expect(appSource).toContain('shouldShowCompileNotice')
    expect(appSource).not.toContain('!(sourceLensDraft && hasSourceLensPreviewDraft)')
    expect(lensSource).toContain("key === 'Escape'")
    expect(lensSource).not.toContain('dangerouslySetInnerHTML={{ __html: sourceLensDraft')
    expect(styles).toContain('.sourceLensButton')
    expect(styles).toContain('.sourceLens')
    expect(styles).toContain('.sourceLensMonacoEditor')
    expect(styles).not.toContain('.sourceLensError')
    expect(styles).toContain('--source-lens-max-width')
    expect(styles).not.toContain(".sourceLens[data-source-lens-vertical='above']")
  })

  test('keeps source lens UI compact with adjacent circular icon actions', () => {
    const styles = readFileSync(stylesPath, 'utf8')
    const sourceLensUiSource = readFileSync(sourceLensUiPath, 'utf8')

    expect(sourceLensUiSource).toContain('data-source-lens-size={sourceLensSizing.size}')
    expect(sourceLensUiSource).toContain('data-testid="source-lens-commit"')
    expect(sourceLensUiSource).toContain('data-testid="source-lens-cancel"')
    expect(sourceLensUiSource).toContain('sourceLensActionCommit')
    expect(sourceLensUiSource).toContain('sourceLensActionCancel')
    expect(sourceLensUiSource).toContain('sourceLensActionIcon')
    expect(sourceLensUiSource).not.toContain('&gt;')
    expect(styles).toContain('.sourceLensActions {\n  position: absolute;')
    expect(styles).toContain('left: calc(100% + 6px);')
    expect(styles).toContain('display: grid;')
    expect(styles).toContain('.sourceLensAction {\n  display: grid;')
    expect(styles).toContain('border-radius: 999px;')
    expect(styles).not.toContain('padding: 6px 58px 6px 6px;')
    expect(styles).not.toContain(".sourceLens[data-source-lens-horizontal='left'] .sourceLensActions")
    expect(styles).toContain('.sourceLensMonacoEditor {\n  display: block;')
    expect(styles).not.toContain('.sourceLensTextarea')
    expect(styles).toContain('width: min(')
  })

  test('finishes source lens edits on blur or boundary arrow without stale commits', () => {
    const appSource = readFileSync(appPath, 'utf8')
    const sourceLensUiSource = readFileSync(sourceLensUiPath, 'utf8')
    const sourceLensMonacoEditorUiSource = readFileSync(
      sourceLensMonacoEditorUiPath,
      'utf8'
    )

    expect(appSource).toContain('sourceLensPendingFinish')
    expect(appSource).toContain('requestSourceLensFinish')
    expect(appSource).toContain('setSourceLensPendingFinish(true)')
    expect(appSource).toContain('sourceLensExitMoveDirectionRef')
    expect(appSource).toContain('sourceLensExitMoveRequestRef')
    expect(appSource).toContain(
      "exitDirection ?? sourceLensExitMoveDirectionRef.current ?? 'down'"
    )
    expect(appSource).toContain('resolveDocumentTargetMoveFromState')
    expect(appSource).toContain('canCommitSourceLensDraft')
    expect(appSource).toContain('handleCommitSourceLens(direction)')
    expect(appSource).toContain('sourceLensError')
    expect(appSource).toContain('handleCancelSourceLens()')
    expect(sourceLensUiSource).toContain('onRequestFinish')
    expect(sourceLensMonacoEditorUiSource).toContain('createSourceLensBoundaryFinishDirection')
    expect(sourceLensMonacoEditorUiSource).toContain(
      'onRequestFinishRef.current(createSourceLensBoundaryFinishDirection(key))'
    )
    expect(sourceLensUiSource).toContain('event.relatedTarget')
    expect(sourceLensMonacoEditorUiSource).toContain(
      'shouldRequestSourceLensBoundaryFinishAfterArrow'
    )
    expect(sourceLensMonacoEditorUiSource).toContain('requestAnimationFrame')
    expect(appSource).toContain('isSourceLensKeyboardEventTarget(event)')
    expect(sourceLensMonacoEditorUiSource).not.toContain('event.stopPropagation()')
    expect(sourceLensMonacoEditorUiSource).toContain("key === 'ArrowUp'")
    expect(sourceLensMonacoEditorUiSource).toContain("key === 'ArrowDown'")
  })

  test('opens trigger source lenses without immediately drafting invalid source', () => {
    const appSource = readFileSync(appPath, 'utf8')
    const openDraftStart = appSource.indexOf('function openSourceLensDraft')
    const openDraftEnd = appSource.indexOf('function openDocumentTargetSourceLensDraftIfNeeded')
    const openDraftSource = appSource.slice(openDraftStart, openDraftEnd)

    expect(openDraftStart).toBeGreaterThan(0)
    expect(openDraftEnd).toBeGreaterThan(openDraftStart)
    expect(openDraftSource).toContain('createLanguageVersionedSourceLensDraft(triggerDraft)')
    expect(openDraftSource).not.toContain('applySourceLensPreviewDraft')
  })

  test('keeps anchored source lens trigger replacement range separate from placeholder state', () => {
    const appSource = readFileSync(appPath, 'utf8')

    expect(appSource).toContain('{ range: pendingAnchoredSourceLensTrigger.range }')
    expect(appSource).not.toContain(
      '!isSameSourceRange(editorState.selectedSourceRange, pendingAnchoredSourceLensTrigger.range)'
    )
  })

  test('restores the Document input bridge focus after source lens finish', () => {
    const appSource = readFileSync(appPath, 'utf8')
    const previewPaneSource = readFileSync(previewPanePath, 'utf8')
    const documentPreviewSource = `${appSource}\n${previewPaneSource}`

    expect(appSource).toContain('sourceLensFocusReturnRequest')
    expect(appSource).toContain('setSourceLensFocusReturnRequest')
    expect(appSource).toContain('documentFocusRequest={sourceLensFocusReturnRequest}')
    expect(previewPaneSource).toContain('documentFocusRequest?: number')
    expect(previewPaneSource).toContain('documentFocusRequest > 0')
    expect(documentPreviewSource).toMatch(
      /documentFocusRequest[\s\S]*inputBridge\.focus\(\{ preventScroll: true \}\)/
    )
  })

  test('keeps document keyboard focus when a structure selection unmounts the input bridge', () => {
    const previewPaneSource = readFileSync(previewPanePath, 'utf8')

    expect(previewPaneSource).toContain('documentSurfaceRef')
    expect(previewPaneSource).toContain('hasDocumentSelectionFeedback')
    expect(previewPaneSource).toContain('documentSurface.focus({ preventScroll: true })')
    expect(previewPaneSource).toMatch(
      /!activeInputBridgePlacement[\s\S]*hasDocumentSelectionFeedback[\s\S]*documentSurface\.focus\(\{ preventScroll: true \}\)/
    )
  })

  test('queues compile requests latest-only instead of starting concurrent sidecar renders', () => {
    const appSource = readFileSync(appPath, 'utf8')

    expect(appSource).toContain('createLatestOnlyAsyncQueue')
    expect(appSource).toContain('compileQueueRef')
    expect(appSource).toContain('compileQueueRef.current?.enqueue')
    expect(appSource).toContain('compileToIncrementalSvgFrame')
    expect(appSource).not.toContain('compileToSvgPagePatch')
    expect(appSource).toContain('getKey: (request) => request.queueKey')
    expect(appSource).not.toContain('void documentIntelligence\n        .compileToIncrementalSvgFrame')
  })

  test('does not expose the old SVG page patch fallback through the desktop app boundary', () => {
    const appSource = readFileSync(appPath, 'utf8')
    const preloadSource = readFileSync(preloadIndexPath, 'utf8')
    const serviceSource = readFileSync(mainDocumentIntelligenceServicePath, 'utf8')
    const sharedSource = readFileSync(sharedDocumentIntelligencePath, 'utf8')
    const desktopBoundarySource = `${appSource}\n${preloadSource}\n${serviceSource}\n${sharedSource}`

    expect(desktopBoundarySource).toContain('compileToIncrementalSvgFrame')
    expect(desktopBoundarySource).not.toContain('compileToSvgPagePatch')
    expect(desktopBoundarySource).not.toContain('RenderedSvgPagePatch')
  })

  test('rehydrates the incremental SVG DOM with a full frame after PreviewPane remounts', () => {
    const appSource = readFileSync(appPath, 'utf8')
    const previewPaneSource = readFileSync(previewPanePath, 'utf8')

    expect(appSource).toContain('handleIncrementalSvgRendererReset')
    expect(appSource).toContain('forceFullRender: true')
    expect(previewPaneSource).toContain("incrementalSvgRenderJob.frame.frameKind !== 'new'")
    expect(previewPaneSource).toContain('rootElement.querySelector')
    expect(appSource).toContain('onIncrementalSvgRendererReset={handleIncrementalSvgRendererReset}')
  })

  test('keeps the incremental SVG root mounted during loading workspace switches', () => {
    const previewPaneSource = readFileSync(previewPanePath, 'utf8')

    expect(previewPaneSource).toContain('const shouldMountIncrementalSvgRoot =')
    expect(previewPaneSource).toContain("previewKind === 'loading'")
    expect(previewPaneSource).toContain('{shouldMountIncrementalSvgRoot ? (')
  })

  test('does not surface incremental SVG DOM render errors as Typst compile failures', () => {
    const appSource = readFileSync(appPath, 'utf8')
    const renderErrorHandlerMatch = appSource.match(
      /const handleIncrementalSvgRenderError = \([\s\S]*?\n  \}/u
    )

    expect(renderErrorHandlerMatch?.[0]).toContain('request.baseSourceRevision !== null')
    expect(renderErrorHandlerMatch?.[0]).toContain('forceFullRender: true')
    expect(renderErrorHandlerMatch?.[0]).not.toContain('markEditorCompileFailed')
    expect(renderErrorHandlerMatch?.[0]).not.toContain('createCompileErrorSummary')
  })

  test('drops the incremental SVG DOM renderer before requesting full-frame recovery', () => {
    const previewPaneSource = readFileSync(previewPanePath, 'utf8')
    const renderEffectCatchMatch = previewPaneSource.match(
      /void applyFrame\(\)\.catch\(\(error\) => \{[\s\S]*?\n    \}\)/u
    )
    const renderEffectCatchSource = renderEffectCatchMatch?.[0] ?? ''

    expect(previewPaneSource).toContain('const resetIncrementalSvgDomRenderer = ({')
    expect(previewPaneSource).toContain('incrementalSvgRendererRef.current = null')
    expect(previewPaneSource).toContain(
      'incrementalSvgRendererRef.current?.dispose({ releaseSession, clearRoot })'
    )
    expect(renderEffectCatchSource).toContain(
      'resetIncrementalSvgDomRenderer({ releaseSession: false, clearRoot: false })'
    )
    expect(
      renderEffectCatchSource.indexOf(
        'resetIncrementalSvgDomRenderer({ releaseSession: false, clearRoot: false })'
      )
    ).toBeLessThan(
      renderEffectCatchSource.indexOf('onIncrementalSvgRenderError')
    )
  })

  test('keeps the incremental SVG DOM renderer on full-window rendering until page cache exists', () => {
    const previewPaneSource = readFileSync(previewPanePath, 'utf8')

    expect(previewPaneSource).not.toContain('createPreviewIncrementalSvgRenderWindow')
    expect(previewPaneSource).not.toContain('createIncrementalSvgRenderWindowForViewport')
    expect(previewPaneSource).toContain('renderer.applyFrame(incrementalSvgRenderJob.frame)')
    expect(previewPaneSource).not.toContain(
      'renderer.applyFrame(incrementalSvgRenderJob.frame, renderWindow)'
    )
  })

  test('does not patch the single incremental SVG root with scroll-only viewport windows', () => {
    const appSource = readFileSync(appPath, 'utf8')

    expect(appSource).not.toContain('incrementalSvgViewportRenderKeyRef')
    expect(appSource).not.toContain('incrementalSvgViewportRenderFrameRef')
    expect(appSource).not.toContain('scheduleIncrementalSvgViewportRender')
    expect(appSource).not.toContain('renderer.renderWindow(renderWindow)')
    expect(appSource).not.toContain('onScroll={handleDocumentSurfaceScroll}')
  })

  test('restores the source lens anchor selection when cancelling without a preview draft', () => {
    const appSource = readFileSync(appPath, 'utf8')

    expect(appSource).toContain('restoreSourceLensAnchorSelection')
    expect(appSource).toContain(
      'const restoredRangeState = applySelectedSourceRange(cancelledState, sourceLensDraft.range)'
    )
    expect(appSource).toContain(
      'applySelectedRenderedSelectionBoxes(restoredRangeState, sourceLensDraft.anchorBoxes)'
    )
  })

  test('routes IME composition commits through the document source edit path without keydown pollution', () => {
    const appSource = readFileSync(appPath, 'utf8')
    const previewPaneSource = readFileSync(previewPanePath, 'utf8')
    const documentInputSource = `${appSource}\n${previewPaneSource}`
    const documentKeyboardShortcutsSource = readFileSync(
      documentKeyboardShortcutsPath,
      'utf8'
    )

    expect(documentInputSource).toContain('applyDocumentCompositionCancel')
    expect(appSource).toContain('applyDocumentCompositionCommit')
    expect(documentInputSource).toContain('applyDocumentCompositionPreview')
    expect(previewPaneSource).toContain('documentInputBridge')
    expect(previewPaneSource).toContain('data-testid="document-input-bridge"')
    expect(previewPaneSource).toContain('inputBridge.focus({ preventScroll: true })')
    expect(previewPaneSource).toContain('event.currentTarget.focus({ preventScroll: true })')
    expect(previewPaneSource).toContain('createDocumentInputBridgePlacement')
    expect(appSource).not.toContain('lastInputBridgePlacementRef')
    expect(appSource).not.toContain('inputBridgeRef.current?.focus()')
    expect(appSource).not.toContain('event.currentTarget.focus()')
    expect(documentInputSource).toContain('event.preventDefault()')
    expect(previewPaneSource).toContain('isInteractiveDocumentControl')
    expect(appSource).toContain('handleDocumentCompositionStart')
    expect(appSource).toContain('handleDocumentCompositionEnd')
    expect(appSource).toContain('handleDocumentInputBridgeInput')
    expect(previewPaneSource).toContain('onCompositionStart')
    expect(previewPaneSource).toContain('onCompositionEnd')
    expect(previewPaneSource).toContain('onInput?.(event)')
    expect(appSource).toContain('extractDocumentInputBridgeText')
    expect(appSource).toContain('extractDocumentCompositionEndText')
    expect(appSource).toContain('isNativeCompositionKeyEvent')
    expect(documentKeyboardShortcutsSource).toContain('keyCode === 229')
    expect(documentKeyboardShortcutsSource).toContain('event.nativeEvent?.isComposing')
    expect(appSource).not.toContain('isDocumentInputBridgeTarget')
    expect(appSource).not.toContain('isPlainDocumentTextKey')
    expect(appSource).not.toContain(
      'if (isDocumentInputBridgeTarget(event) && isPlainDocumentTextKey(event))'
    )
    expect(appSource).toMatch(
      /if \(event\.key\.length === 1\) \{[\s\S]*event\.preventDefault\(\)[\s\S]*applyDocumentTextInput\(currentState, event\.key\)/
    )
  })

  test('anchors the native document input bridge to the provider-backed caret', () => {
    const styles = readFileSync(stylesPath, 'utf8')
    const documentInputBridgeSource = readFileSync(documentInputBridgePath, 'utf8')
    const previewPaneSource = readFileSync(previewPanePath, 'utf8')
    const inputBridgeRule = styles.match(/\.documentInputBridge \{[^}]+\}/)?.[0] ?? ''

    expect(previewPaneSource).toContain('createDocumentInputBridgePlacement')
    expect(documentInputBridgeSource).toContain('createDocumentInputBridgeStyle')
    expect(documentInputBridgeSource).toContain('selectedRenderedPositions[0]')
    expect(documentInputBridgeSource).toContain('createPageOverlayCaretBox')
    expect(previewPaneSource).toContain('style={documentInputBridgeStyle}')
    expect(inputBridgeRule).toContain('position: absolute;')
    expect(inputBridgeRule).toContain('z-index: 3;')
    expect(inputBridgeRule).toContain('width: min(18em, 45vw);')
    expect(inputBridgeRule).not.toContain('position: fixed;')
    expect(inputBridgeRule).not.toContain('top: 0;')
    expect(inputBridgeRule).not.toContain('left: 0;')
    expect(inputBridgeRule).not.toContain('z-index: -1;')
    expect(inputBridgeRule).not.toContain('\n  width: 1px;')
  })

  test('does not reuse stale document input bridge placement when the provider has no caret', () => {
    const previewPaneSource = readFileSync(previewPanePath, 'utf8')

    expect(previewPaneSource).toContain('createDocumentInputBridgePlacement')
    expect(previewPaneSource).not.toContain('lastInputBridgePlacementRef')
    expect(previewPaneSource).not.toContain('lastInputBridgePlacementRef.current')
    expect(previewPaneSource).not.toContain('?? (lastInputBridgePlacementRef.current')
  })

  test('keeps the native input bridge mounted during IME composition remap gaps', () => {
    const previewPaneSource = readFileSync(previewPanePath, 'utf8')

    expect(previewPaneSource).toContain('compositionInputBridgePlacement')
    expect(previewPaneSource).toContain('setCompositionInputBridgePlacement(inputBridgePlacement)')
    expect(previewPaneSource).toContain('activeInputBridgePlacement')
    expect(previewPaneSource).toContain('const activeInputBridgePlacement = isInputBridgeComposing')
    expect(previewPaneSource).toContain('? (compositionInputBridgePlacement ?? inputBridgePlacement)')
    expect(previewPaneSource).not.toContain('lastInputBridgePlacementRef')
  })

  test('renders composition preedit through a rollback-only Typst draft instead of bridge text', () => {
    const styles = readFileSync(stylesPath, 'utf8')
    const appSource = readFileSync(appPath, 'utf8')
    const previewPaneSource = readFileSync(previewPanePath, 'utf8')
    const documentInputSource = `${appSource}\n${previewPaneSource}`
    const compositionEndHandlerStart = previewPaneSource.indexOf('onCompositionEnd={(event) => {')
    const inputHandlerStart = previewPaneSource.indexOf('onInput={(event) => {')
    const compositionEndHandler =
      compositionEndHandlerStart >= 0 && inputHandlerStart > compositionEndHandlerStart
        ? previewPaneSource.slice(compositionEndHandlerStart, inputHandlerStart)
        : ''

    expect(previewPaneSource).toContain('isInputBridgeComposing')
    expect(previewPaneSource).toContain("data-composing={isInputBridgeComposing ? 'true' : undefined}")
    expect(previewPaneSource).toContain("setIsInputBridgeComposing(true)")
    expect(previewPaneSource).toContain("setIsInputBridgeComposing(false)")
    expect(documentInputSource).toContain('applyDocumentCompositionPreview(currentState, text)')
    expect(documentInputSource).toContain('applyDocumentCompositionCancel(currentState)')
    expect(appSource).toContain('nativeEvent.isComposing')
    expect(previewPaneSource).toContain('isCompositionSessionInput')
    expect(previewPaneSource).toContain('isInputBridgeComposing || isComposingInput')
    expect(previewPaneSource).toContain('scheduleInputBridgeCompositionRelease')
    expect(previewPaneSource).toContain('releaseInputBridgeCompositionPlacement')
    expect(styles).not.toContain(".documentInputBridge[data-composing='true']")
    expect(compositionEndHandler).toContain('scheduleInputBridgeCompositionRelease()')
    expect(compositionEndHandler).not.toContain('setIsInputBridgeComposing(false)')
    expect(compositionEndHandler).not.toContain('setCompositionInputBridgePlacement(null)')
    expect(compositionEndHandler).not.toContain("event.currentTarget.value = ''")
  })

  test('routes Shift+Arrow through document source selection movement', () => {
    const appSource = readFileSync(appPath, 'utf8')
    const documentKeyboardShortcutsSource = readFileSync(
      documentKeyboardShortcutsPath,
      'utf8'
    )

    expect(appSource).toContain('applyDocumentSelectionMove')
    expect(appSource).toContain('if (isDocumentArrowKey(event.key))')
    expect(appSource).toContain('event.shiftKey')
    expect(documentKeyboardShortcutsSource).toContain("key === 'ArrowUp'")
    expect(documentKeyboardShortcutsSource).toContain("? 'up'")
  })

  test('routes Enter on document selections to source lens instead of document newline insertion', () => {
    const appSource = readFileSync(appPath, 'utf8')

    expect(appSource).toContain('shouldOpenDocumentSelectionLensOnEnter')
    expect(appSource).toContain('handleOpenSourceLens()')

    const enterBranch = appSource.indexOf("if (event.key === 'Enter')")
    const enterBranchSource = appSource.slice(enterBranch, appSource.indexOf("if (isDocumentArrowKey(event.key))"))
    const shiftEnterBranch = enterBranchSource.indexOf('if (event.shiftKey)')
    const lensBranch = enterBranchSource.indexOf('shouldOpenDocumentSelectionLensOnEnter')
    const newlineBranches = [...enterBranchSource.matchAll(/applyDocumentTextInput\(currentState, '\\n'\)/g)].map(
      (match) => match.index ?? -1
    )

    expect(enterBranch).toBeGreaterThan(0)
    expect(shiftEnterBranch).toBeGreaterThan(0)
    expect(lensBranch).toBeGreaterThan(0)
    expect(newlineBranches.some((index) => index > shiftEnterBranch && index < lensBranch)).toBe(
      true
    )
    expect(newlineBranches.some((index) => index > lensBranch)).toBe(true)
  })

  test('routes Enter on source-backed document targets to the source lens before newline insertion', () => {
    const appSource = readFileSync(appPath, 'utf8')

    const enterBranch = appSource.indexOf("if (event.key === 'Enter')")
    const enterBranchSource = appSource.slice(enterBranch, appSource.indexOf("if (isDocumentArrowKey(event.key))"))
    const documentTargetLensBranch = enterBranchSource.indexOf(
      'createDocumentTargetSourceLensDraft(editorState)'
    )
    const selectionLensBranch = enterBranchSource.indexOf('shouldOpenDocumentSelectionLensOnEnter')
    const finalNewlineBranch = enterBranchSource.lastIndexOf(
      "applyDocumentTextInput(currentState, '\\n')"
    )

    expect(enterBranch).toBeGreaterThan(0)
    expect(documentTargetLensBranch).toBeGreaterThan(0)
    expect(selectionLensBranch).toBeGreaterThan(documentTargetLensBranch)
    expect(finalNewlineBranch).toBeGreaterThan(selectionLensBranch)
  })

  test('auto-opens source lens when document navigation reaches a source-backed target', () => {
    const appSource = readFileSync(appPath, 'utf8')

    expect(appSource).toContain('openDocumentTargetSourceLensDraftIfNeeded')
    expect(appSource).toMatch(
      /useEffect\(\(\) => \{[\s\S]*openDocumentTargetSourceLensDraftIfNeeded\(\)[\s\S]*documentInvisibleSourceTarget[\s\S]*documentProviderCoarseTarget/
    )
  })

  test('routes primary left and right arrows through semantic document boundary movement', () => {
    const appSource = readFileSync(appPath, 'utf8')

    expect(appSource).toContain('isDocumentBoundaryMoveShortcut')
    expect(appSource).toContain("applyDocumentSelectionMove(currentState, direction, 'word')")
    expect(appSource).toContain("resolveDocumentTargetMove(direction, 'word')")

    const boundaryShortcut = appSource.indexOf('if (isDocumentBoundaryMoveShortcut(event)')
    const modifierEarlyReturn = appSource.indexOf(
      'event.altKey ||\n      event.ctrlKey ||\n      event.metaKey'
    )
    const boundaryBlock = appSource.slice(
      boundaryShortcut,
      appSource.indexOf('if (\n      event.altKey', boundaryShortcut)
    )

    expect(boundaryShortcut).toBeGreaterThan(0)
    expect(modifierEarlyReturn).toBeGreaterThan(boundaryShortcut)
    expect(boundaryBlock).toContain('resolveDocumentTargetMove')
    expect(boundaryBlock).not.toContain('applyDocumentCaretMove')
  })

  test('routes plain document arrow movement through provider document target resolution', () => {
    const appSource = readFileSync(appPath, 'utf8')

    expect(appSource).toContain('documentTargetForSourceOffset')
    expect(appSource).toContain('createDocumentCaretMoveTargetRange')
    expect(appSource).toContain('createDocumentTargetMoveIntent')
    expect(appSource).toContain('applyDocumentTargetMoveIntent')
    expect(appSource).not.toContain('createDocumentTargetMoveRetryRange')

    const arrowStart = appSource.indexOf('if (isDocumentArrowKey(event.key))')
    const arrowBlock = appSource.slice(
      arrowStart,
      appSource.indexOf("if (event.key.length === 1)", arrowStart)
    )

    expect(arrowStart).toBeGreaterThan(0)
    expect(arrowBlock).toContain('resolveDocumentTargetMove')
    expect(arrowBlock).not.toContain('applyDocumentCaretMove(currentState, direction)')
  })

  test('routes collapsed document Backspace and Delete through provider-backed deletion targets', () => {
    const appSource = readFileSync(appPath, 'utf8')

    expect(appSource).toContain('resolveDocumentDeletion')
    expect(appSource).toContain('createDocumentDeletionTargetContext')
    expect(appSource).toContain('createDocumentDeletionTargetProbeRange')
    expect(appSource).toContain('applyDocumentDeletionTargetResolution')
    expect(appSource).toContain('context')

    const backspaceStart = appSource.indexOf("if (event.key === 'Backspace')")
    const backspaceBlock = appSource.slice(
      backspaceStart,
      appSource.indexOf("if (event.key === 'Delete')", backspaceStart)
    )
    const deleteStart = appSource.indexOf("if (event.key === 'Delete')")
    const deleteBlock = appSource.slice(
      deleteStart,
      appSource.indexOf("if (event.key === 'Enter')", deleteStart)
    )

    expect(backspaceStart).toBeGreaterThan(0)
    expect(deleteStart).toBeGreaterThan(0)
    expect(backspaceBlock).toContain("resolveDocumentDeletion('backspace')")
    expect(deleteBlock).toContain("resolveDocumentDeletion('delete')")
    expect(backspaceBlock).not.toContain('applyDocumentBackspace')
    expect(deleteBlock).not.toContain('applyDocumentDelete')

    const deletionStart = appSource.indexOf(
      'function resolveDocumentDeletion(direction: DocumentDeletionDirection)'
    )
    const deletionBlock = appSource.slice(
      deletionStart,
      appSource.indexOf('function openSourceLensDraft', deletionStart)
    )
    expect(deletionStart).toBeGreaterThan(0)
    expect(deletionBlock).toContain('offset: probeRange.start.offset')
    expect(deletionBlock).not.toContain('offset: sourceState.selectedSourceRange.start.offset')
  })

  test('delegates collapsed source feedback resolution to the DocumentTarget-aware helper', () => {
    const appSource = readFileSync(appPath, 'utf8')
    const mappingStart = appSource.indexOf(
      'const renderedMappingPromise = shouldResolveSelection'
    )
    const mappingSource = appSource.slice(
      mappingStart,
      appSource.indexOf(
        'return () => {\n      cancelled = true',
        mappingStart
      )
    )

    expect(mappingStart).toBeGreaterThan(0)
    expect(appSource).toContain('resolveDocumentCollapsedSourceFeedback')
    expect(mappingSource).toContain('resolveDocumentCollapsedSourceFeedback')
    expect(mappingSource).toContain('applyDocumentCaretMappingResult')
    expect(mappingSource).not.toContain('pickDocumentStructureFallbackRange')
    expect(mappingSource).not.toContain('selectionLadderForSourceRange')
    expect(mappingSource).not.toContain("kind: 'structure-selection'")
  })

  test('routes document pointer drags through provider-backed source ranges', () => {
    const appSource = readFileSync(appPath, 'utf8')
    const previewPaneSource = readFileSync(previewPanePath, 'utf8')
    const documentPointerSource = `${appSource}\n${previewPaneSource}`

    expect(appSource).toContain('handlePreviewPageDragStart')
    expect(appSource).toContain('handlePreviewPageDragMove')
    expect(appSource).toContain('handlePreviewPageDragEnd')
    expect(appSource).toContain('handlePreviewPageDoubleClick')
    expect(appSource).toContain('handlePreviewPageShiftClick')
    expect(previewPaneSource).toContain('onPageDoubleClick')
    expect(previewPaneSource).toContain('onPageDragMove')
    expect(appSource).toContain('createSourceRangeBetweenSourceRanges')
    expect(appSource).toContain('applyDocumentDragSelection')
    expect(appSource).toContain('applyDocumentDoubleClickSelection')
    expect(appSource).toContain('applyDocumentShiftClickSelection')
    expect(appSource).toContain('documentDragRequestIdRef')
    expect(documentPointerSource).toContain('shiftKey')
    expect(previewPaneSource).toContain('onDoubleClick')
    expect(previewPaneSource).toContain('setPointerCapture')
    expect(previewPaneSource).toContain('onPointerMove')
    expect(previewPaneSource).toContain('onPointerUp')
    expect(appSource).toContain('resolveSourceRangeForPagePoint')
    expect(documentPointerSource).not.toContain('window.getSelection()')
    expect(documentPointerSource).not.toContain('.textContent')
  })

  test('uses the active preview snapshot when resolving document clicks from anchor drafts', () => {
    const appSource = readFileSync(appPath, 'utf8')
    const resolverStart = appSource.indexOf('function resolveSourceRangeForPagePoint')
    const resolverSource = appSource.slice(
      resolverStart,
      appSource.indexOf('\n  }\n}', resolverStart)
    )

    expect(resolverStart).toBeGreaterThan(0)
    expect(resolverSource).toContain(
      'currentRenderGeneration: sourceState.preview.snapshot.renderGeneration'
    )
    expect(resolverSource).toContain(
      'currentSourceRevision: sourceState.preview.snapshot.sourceRevision'
    )
    expect(resolverSource).toContain('workspace: sourceState.workspace')
    expect(resolverSource).not.toContain(
      'currentSourceRevision: sourceState.workspace.sourceRevision'
    )
  })

  test('uses placeholder anchor fallback for empty-document provider misses', () => {
    const appSource = readFileSync(appPath, 'utf8')
    const clickStart = appSource.indexOf('function handlePreviewPagePoint')
    const clickSource = appSource.slice(
      clickStart,
      appSource.indexOf('  function resolveSourceRangeForPagePoint', clickStart)
    )

    expect(clickStart).toBeGreaterThan(0)
    expect(appSource).toContain('applyDocumentProviderMissPlaceholderAnchor')
    expect(clickSource).toContain(
      'return applyDocumentProviderMissPlaceholderAnchor(currentState)'
    )
    expect(clickSource).toContain('applySelectedSourceRange(currentState, range)')
  })

  test('keeps document surface focus handling from blocking page point mapping', () => {
    const previewPaneSource = readFileSync(previewPanePath, 'utf8')
    const surfacePointerStart = previewPaneSource.indexOf(
      'onPointerDown={(event) => {\n        if (isInteractiveDocumentControl(event.target)) {'
    )
    const surfacePointerSource = previewPaneSource.slice(
      surfacePointerStart,
      previewPaneSource.indexOf('      tabIndex={previewKind ===', surfacePointerStart)
    )

    expect(surfacePointerStart).toBeGreaterThan(0)
    expect(surfacePointerSource).toContain('inputBridge.focus({ preventScroll: true })')
    expect(surfacePointerSource).not.toContain('event.preventDefault()')
  })

  test('routes document copy and cut through selected source ranges', () => {
    const appSource = readFileSync(appPath, 'utf8')

    expect(appSource).toContain('applyDocumentCut')
    expect(appSource).toContain('createSelectedSourceText')
    expect(appSource).toContain('canCutDocument')
    expect(appSource).toContain('handleDocumentCopy')
    expect(appSource).toContain('handleDocumentCut')
    expect(appSource).toContain('onCopy')
    expect(appSource).toContain('onCut')
  })

  test('surfaces provider unavailable without enabling fake document intelligence', () => {
    const styles = readFileSync(stylesPath, 'utf8')
    const appSource = readFileSync(appPath, 'utf8')

    expect(appSource).toContain('data-provider-status')
    expect(appSource).toContain('isProviderUnavailable')
    expect(appSource).toContain('data-testid="provider-notice"')
    expect(appSource).toContain(
      'aria-label="Typst engine unavailable. Real preview and source mapping are disabled."'
    )
    expect(appSource).toContain('Typst engine unavailable.')
    expect(appSource).toContain('!documentIntelligence')
    expect(appSource).toContain("editorState.preview.kind === 'typst'")
    expect(appSource).toContain('const canUseDocumentIntelligence =')
    expect(appSource).toContain(
      "Boolean(documentIntelligence) && editorState.preview.kind === 'typst'"
    )
    expect(appSource).toContain('canUseDocumentIntelligence={canUseDocumentIntelligence}')
    expect(styles).toContain('.providerNotice')
    expect(styles).toContain('.providerNotice span')
  })

  test('uses a real first-render loading surface instead of source-derived scaffold text', () => {
    const styles = readFileSync(stylesPath, 'utf8')
    const appSource = readFileSync(appPath, 'utf8')
    const previewPaneSource = readFileSync(previewPanePath, 'utf8')

    expect(appSource).toContain('createInitialLoadingEditorState')
    expect(previewPaneSource).toContain("data-testid=\"preview-loading\"")
    expect(previewPaneSource).toContain("data-testid=\"preview-first-render-error\"")
    expect(previewPaneSource).toContain('const shouldMountIncrementalSvgRoot =')
    expect(previewPaneSource).toContain("previewKind === 'loading'")
    expect(previewPaneSource).toContain('{shouldMountIncrementalSvgRoot ? (')
    expect(previewPaneSource).toContain("role=\"progressbar\"")
    expect(previewPaneSource).toContain('aria-label="Loading"')
    expect(previewPaneSource).toContain('<strong>Loading</strong>')
    expect(previewPaneSource).not.toContain('Loading Typst preview')
    expect(previewPaneSource).not.toContain('Loading Tylina')
    expect(appSource).toContain("editorState.preview.kind === 'typst'")
    expect(styles).toContain('.previewLoading')
    expect(styles).toContain('position: absolute')
    expect(styles).toContain('inset: 0')
    expect(styles).toContain('z-index: 8')
    expect(styles).toContain('background: #ffffff')
    expect(styles).toContain('.previewProgress')
    expect(styles).toContain('.previewFirstRenderError')
  })

  test('shows a no-main workspace surface instead of stale document content while browsing folders', () => {
    const styles = readFileSync(stylesPath, 'utf8')
    const appSource = readFileSync(appPath, 'utf8')
    const previewPaneSource = readFileSync(previewPanePath, 'utf8')

    expect(appSource).toContain('const isBrowsingWorkspaceWithoutMain =')
    expect(appSource).toContain('createBrowsingWorkspaceRecordFromPersistedWorkspaceSession')
    expect(appSource).toContain('createPersistedWorkspaceSessionFromBrowsingWorkspaceRecord')
    expect(appSource).toContain('WorkspaceNoMainDocumentSurface')
    expect(appSource).toContain('isBrowsingWorkspaceWithoutMain ? (')
    expect(previewPaneSource).toContain('data-preview-kind="workspace-empty"')
    expect(previewPaneSource).toContain('data-testid="workspace-empty-document"')
    expect(previewPaneSource).toContain('Double-click a Typst file in Files to set the main file.')
    expect(styles).toContain('.workspaceEmptyDocument')
    expect(styles).toContain('.workspaceEmptyState')
  })
})
