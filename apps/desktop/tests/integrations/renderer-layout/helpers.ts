import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export function createLayoutTestPaths() {
  const desktopRootPath = fileURLToPath(new URL('../../..', import.meta.url))
  const rendererSrcPath = join(desktopRootPath, '../../packages/editor/src')
  const mainSrcPath = join(desktopRootPath, 'src/main')
  const sharedSrcPath = join(desktopRootPath, '../../packages/editor-host/src')

  return {
    appPreferencesPath: join(rendererSrcPath, 'app/preferences.ts'),
    compileUseQueuePath: join(rendererSrcPath, 'compile/use-compile-queue.ts'),
    documentCompileQueuePath: join(
      rendererSrcPath,
      'document/use-document-compile-queue.ts'
    ),
    documentKeyboardShortcutsPath: join(rendererSrcPath, 'document/keyboard-shortcuts.ts'),
    documentInputHandlersPath: join(rendererSrcPath, 'document/use-document-input-handlers.ts'),
    documentInputBridgePath: join(rendererSrcPath, 'document/input-bridge.ts'),
    documentPanePath: join(rendererSrcPath, 'document/document-pane.tsx'),
    documentPreambleAreaPath: join(rendererSrcPath, 'document/preamble-area/ui.tsx'),
    documentPageInteractionsPath: join(rendererSrcPath, 'document/page-interactions.ts'),
    documentTargetResolutionPath: join(rendererSrcPath, 'document/use-document-target-resolution.ts'),
    renderedSourceFeedbackPath: join(rendererSrcPath, 'document/use-rendered-source-feedback.ts'),
    previewPanePath: join(rendererSrcPath, 'document/preview-pane.tsx'),
    sourceLensOverlayHostPath: join(
      rendererSrcPath,
      'document/source-lens-overlay-host.tsx'
    ),
    incrementalSvgDocumentRendererPath: join(
      rendererSrcPath,
      'document/use-incremental-svg-document-renderer.ts'
    ),
    previewOverlaysPath: join(rendererSrcPath, 'document/preview-overlays.tsx'),
    previewGeometryPath: join(rendererSrcPath, 'preview/geometry.ts'),
    stylesPath: join(rendererSrcPath, 'styles.css'),
    appPath: join(rendererSrcPath, 'App.tsx'),
    appSurfacePath: join(rendererSrcPath, 'app/app-surface.tsx'),
    appChromePath: join(rendererSrcPath, 'app/chrome.tsx'),
    appWindowEditorEffectsPath: join(
      rendererSrcPath,
      'app/use-window-editor-effects.ts'
    ),
    sourcePaneUiPath: join(rendererSrcPath, 'source-editor/pane-ui.tsx'),
    monacoSourceEditorUiPath: join(rendererSrcPath, 'source-editor/monaco/ui.tsx'),
    monacoSourceEditorLanguageProvidersPath: join(rendererSrcPath, 'source-editor/monaco/language-providers.ts'),
    monacoSourceEditorLanguageProviderHelpersPath: join(rendererSrcPath, 'source-editor/monaco/language-provider-helpers.ts'),
    monacoSourceEditorLanguageFeaturesPath: join(rendererSrcPath, 'source-editor/monaco/language-features.ts'),
    monacoSourceEditorCompletionPath: join(rendererSrcPath, 'source-editor/monaco/completion.ts'),
    sourceEditorLanguageServiceUseSessionPath: join(rendererSrcPath, 'source-editor/language-service/use-session.ts'),
    monacoTypstConfigPath: join(rendererSrcPath, 'source-editor/monaco/typst-config.ts'),
    sourceLensUiPath: join(rendererSrcPath, 'source-lens/ui.tsx'),
    sourceLensAppBridgePath: join(rendererSrcPath, 'source-lens/app-bridge.ts'),
    sourceLensControllerPath: join(rendererSrcPath, 'source-lens/use-source-lens-controller.ts'),
    sourceLensMonacoEditorUiPath: join(rendererSrcPath, 'source-lens/monaco/editor-ui.tsx'),
    sourceLensMonacoLanguageProvidersPath: join(rendererSrcPath, 'source-lens/monaco/language-providers.ts'),
    sourceLensMonacoLanguageProviderCachePath: join(rendererSrcPath, 'source-lens/monaco/language-provider-cache.ts'),
    workspaceSidebarUiPath: join(rendererSrcPath, 'workspace/sidebar-ui.tsx'),
    workspaceCollectionsUiPath: join(rendererSrcPath, 'workspace/collections-ui.tsx'),
    workspaceRecentItemPath: join(rendererSrcPath, 'workspace/recent-item.tsx'),
    workspaceSidebarResizePath: join(
      rendererSrcPath,
      'workspace/sidebar-resize-handle.tsx'
    ),
    workspaceFileTreePath: join(rendererSrcPath, 'workspace/file-tree.tsx'),
    workspaceUseSessionPath: join(rendererSrcPath, 'workspace/use-workspace-session.ts'),
    workspaceSessionPersistencePath: join(
      rendererSrcPath,
      'workspace/session-persistence.ts'
    ),
    workspaceViewCommandsPath: join(rendererSrcPath, 'workspace/use-workspace-view-commands.ts'),
    splitLayoutPath: join(rendererSrcPath, 'split/layout.ts'),
    splitSurfaceUiPath: join(rendererSrcPath, 'split/surface-ui.tsx'),
    desktopPackagePath: join(desktopRootPath, 'package.json'),
    mainIndexPath: join(mainSrcPath, 'index.ts'),
    mainDocumentIntelligenceServicePath: join(mainSrcPath, 'document-intelligence/service.ts'),
    preloadIndexPath: join(desktopRootPath, 'src/preload/index.ts'),
    rendererIndexPath: join(desktopRootPath, 'src/renderer/index.html'),
    sharedDocumentIntelligencePath: join(sharedSrcPath, 'document-intelligence.ts')
  }
}

export function readRendererStyles(paths: ReturnType<typeof createLayoutTestPaths>): string {
  return readCssWithLocalImports(paths.stylesPath)
}

function readCssWithLocalImports(cssPath: string): string {
  const css = readFileSync(cssPath, 'utf8').replace(/\r\n?/g, '\n')
  return css.replace(/^@import ['"](.+)['"];$/gm, (_match, importPath: string) => {
    if (!importPath.startsWith('.')) {
      return ''
    }
    return readCssWithLocalImports(join(cssPath, '..', importPath))
  })
}
