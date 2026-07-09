import { readFileSync } from 'node:fs'

import { describe, expect, test } from 'vitest'

import { createLayoutTestPaths, readRendererStyles } from './helpers'

const paths = createLayoutTestPaths()

describe('Typst preview layout CSS: source editor', () => {
  test('allows source editor TextMate wasm without enabling general eval', () => {
    const rendererIndex = readFileSync(paths.rendererIndexPath, 'utf8')

    expect(rendererIndex).toContain('Content-Security-Policy')
    expect(rendererIndex).toContain("script-src 'self' 'wasm-unsafe-eval'")
    expect(rendererIndex).toContain("img-src 'self' data: blob: https://packages.typst.org")
    expect(rendererIndex).not.toContain("'unsafe-eval'")
  })

  test('passes collapsed Document selections into Monaco source selections in Split mode', () => {
    const monacoSourceEditorUiSource = readFileSync(paths.monacoSourceEditorUiPath, 'utf8')

    expect(monacoSourceEditorUiSource).toContain('applyMonacoSourceSelection')
    expect(monacoSourceEditorUiSource).toContain('createSourceEditorNativeSelection')
    expect(monacoSourceEditorUiSource).toContain('nativeSourceSelection')
    expect(monacoSourceEditorUiSource).not.toContain('editor.setSelection(selection)')
    expect(monacoSourceEditorUiSource).toContain('createMonacoSelectionFromSourceSelection')
  })

  test('renders SourcePane through a Monaco adapter instead of textarea mirror DOM', () => {
    const sourcePaneUiSource = readFileSync(paths.sourcePaneUiPath, 'utf8')

    expect(sourcePaneUiSource).toContain('className="sourcePaneShell"')
    expect(sourcePaneUiSource).toContain('data-active={isActive ?')
    expect(sourcePaneUiSource).toContain('<MonacoSourceEditor')
    expect(sourcePaneUiSource).not.toContain('<textarea')
    expect(sourcePaneUiSource).not.toContain('sourcePaneMirror')
  })

  test('keeps SourcePane UI in an adapter file with source document identity attrs', () => {
    const appSource = readFileSync(paths.appPath, 'utf8')
    const sourcePaneUiSource = readFileSync(paths.sourcePaneUiPath, 'utf8')

    expect(appSource).toContain("from './source-editor/pane-ui'")
    expect(sourcePaneUiSource).toContain('sourceDocument: SourceEditorDocument')
    expect(sourcePaneUiSource).toContain('data-source-uri={sourceDocument.uri}')
    expect(sourcePaneUiSource).toContain('data-source-language={sourceDocument.languageId}')
    expect(sourcePaneUiSource).toContain('data-source-version={sourceDocument.version}')
  })

  test('uses Monaco as the SourcePane editor surface with source document model identity', () => {
    const sourcePaneUiSource = readFileSync(paths.sourcePaneUiPath, 'utf8')
    const monacoSourceEditorUiSource = readFileSync(paths.monacoSourceEditorUiPath, 'utf8')
    const monacoTypstConfigSource = readFileSync(paths.monacoTypstConfigPath, 'utf8')
    const desktopPackage = readFileSync(paths.desktopPackagePath, 'utf8')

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
    const appSource = readFileSync(paths.appPath, 'utf8')
    const sourceEditorLanguageServiceUseSessionSource = readFileSync(
      paths.sourceEditorLanguageServiceUseSessionPath,
      'utf8'
    )
    const sourcePaneUiSource = readFileSync(paths.sourcePaneUiPath, 'utf8')
    const monacoSourceEditorUiSource = readFileSync(paths.monacoSourceEditorUiPath, 'utf8')
    const monacoSourceEditorLanguageProvidersSource = readFileSync(
      paths.monacoSourceEditorLanguageProvidersPath,
      'utf8'
    )
    const lspSyncSource = `${appSource}\n${sourceEditorLanguageServiceUseSessionSource}`

    expect(appSource).toContain('syncedSourceEditorDocument')
    expect(lspSyncSource).toContain(
      'const nextSyncedDocument = { uri: document.uri, version: document.version }'
    )
    expect(lspSyncSource).toContain('setSyncedDocument(nextSyncedDocument)')
    expect(lspSyncSource).toContain('setSyncedDocument(null)')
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
    const styles = readRendererStyles(paths)
    const monacoSourceEditorUiSource = readFileSync(paths.monacoSourceEditorUiPath, 'utf8')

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
    const monacoSourceEditorUiSource = readFileSync(paths.monacoSourceEditorUiPath, 'utf8')

    expect(monacoSourceEditorUiSource).toContain("inlayHints: { enabled: 'off' }")
  })

  test('emits Source pane selection changes from Monaco cursor selection updates', () => {
    const monacoSourceEditorUiSource = readFileSync(paths.monacoSourceEditorUiPath, 'utf8')

    expect(monacoSourceEditorUiSource).toContain('onDidChangeCursorSelection')
    expect(monacoSourceEditorUiSource).toContain('if (applyingExternalChangeRef.current)')
    expect(monacoSourceEditorUiSource).toContain('createSourceSelectionFromMonacoSelection')
    expect(monacoSourceEditorUiSource).toContain('model.getOffsetAt')
  })

  test('renders LSP diagnostics as Monaco markers without a persistent diagnostics panel', () => {
    const appSource = readFileSync(paths.appPath, 'utf8')
    const sourceEditorLanguageServiceUseSessionSource = readFileSync(
      paths.sourceEditorLanguageServiceUseSessionPath,
      'utf8'
    )
    const sourcePaneUiSource = readFileSync(paths.sourcePaneUiPath, 'utf8')
    const monacoSourceEditorUiSource = readFileSync(paths.monacoSourceEditorUiPath, 'utf8')
    const monacoSourceEditorLanguageProvidersSource = readFileSync(
      paths.monacoSourceEditorLanguageProvidersPath,
      'utf8'
    )
    const monacoTypstConfigSource = readFileSync(paths.monacoTypstConfigPath, 'utf8')
    const sourceUi = `${appSource}\n${sourceEditorLanguageServiceUseSessionSource}\n${sourcePaneUiSource}\n${monacoSourceEditorUiSource}\n${monacoTypstConfigSource}`

    expect(appSource).toContain('sourceEditorDiagnosticMarkers')
    expect(sourceEditorLanguageServiceUseSessionSource).toContain(
      'onDiagnosticMarkers: setDiagnosticMarkers'
    )
    expect(sourceUi).toContain('diagnosticMarkers={sourceEditorDiagnosticMarkers}')
    expect(sourcePaneUiSource).toContain('diagnosticMarkers: SourceEditorDiagnosticMarker[]')
    expect(monacoSourceEditorUiSource).toContain('diagnosticMarkers: SourceEditorDiagnosticMarker[]')
    expect(monacoSourceEditorUiSource).toContain('monaco.editor.setModelMarkers')
    expect(monacoSourceEditorUiSource).toContain("SOURCE_EDITOR_DIAGNOSTIC_MARKER_OWNER")
    expect(sourceUi).not.toContain('diagnosticsPanel')
    expect(sourceUi).not.toContain('diagnosticsStatus')
  })

  test('registers Monaco completion, hover, signature help, document highlight/link, folding range, color, inlay hint, rename, formatting, code action, selection range, and semantic token providers against the LSP session', () => {
    const appSource = readFileSync(paths.appPath, 'utf8')
    const sourcePaneUiSource = readFileSync(paths.sourcePaneUiPath, 'utf8')
    const monacoSourceEditorUiSource = readFileSync(paths.monacoSourceEditorUiPath, 'utf8')
    const monacoSourceEditorLanguageProvidersSource = readFileSync(
      paths.monacoSourceEditorLanguageProvidersPath,
      'utf8'
    )
    const monacoSourceEditorLanguageProviderHelpersSource = readFileSync(
      paths.monacoSourceEditorLanguageProviderHelpersPath,
      'utf8'
    )
    const monacoTypstConfigSource = readFileSync(paths.monacoTypstConfigPath, 'utf8')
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
    expect(monacoSourceEditorLanguageProviderHelpersSource).toContain(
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
    expect(monacoSourceEditorLanguageProviderHelpersSource).toContain(
      'monaco.languages.CompletionTriggerKind.Invoke'
    )
    expect(monacoSourceEditorLanguageProviderHelpersSource).toContain('triggerKind: 1')
    expect(monacoSourceEditorLanguageProviderHelpersSource).toContain('triggerKind: 2')
    expect(monacoSourceEditorLanguageProviderHelpersSource).toContain('triggerKind: 3')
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
      paths.monacoSourceEditorLanguageFeaturesPath,
      'utf8'
    )
    const monacoSourceEditorCompletionSource = readFileSync(
      paths.monacoSourceEditorCompletionPath,
      'utf8'
    )
    const monacoSourceEditorLanguageProvidersSource = readFileSync(
      paths.monacoSourceEditorLanguageProvidersPath,
      'utf8'
    )
    const sourceLensMonacoLanguageProvidersSource = readFileSync(
      paths.sourceLensMonacoLanguageProvidersPath,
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
    const monacoSourceEditorUiSource = readFileSync(paths.monacoSourceEditorUiPath, 'utf8')
    const monacoTypstConfigSource = readFileSync(paths.monacoTypstConfigPath, 'utf8')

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
    const monacoSourceEditorUiSource = readFileSync(paths.monacoSourceEditorUiPath, 'utf8')

    expect(monacoSourceEditorUiSource).not.toContain(
      'if (!languageServiceSession || !isLanguageServiceDocumentSynced)'
    )
    expect(monacoSourceEditorUiSource).not.toContain(
      'sourceDocument.languageId, isLanguageServiceDocumentSynced'
    )
    expect(monacoSourceEditorUiSource).toContain('}, [languageServiceSession, sourceDocument.languageId])')
  })

  test('wires Source/Split editor documents to the preload LSP session without starting it in Document-only', () => {
    const appSource = readFileSync(paths.appPath, 'utf8')
    const sourceEditorLanguageServiceUseSessionSource = readFileSync(
      paths.sourceEditorLanguageServiceUseSessionPath,
      'utf8'
    )
    const lspSyncSource = `${appSource}\n${sourceEditorLanguageServiceUseSessionSource}`

    expect(appSource).toContain("from './source-editor/language-service/use-session'")
    expect(appSource).toContain('window.tylina?.sourceEditorLanguageService')
    expect(sourceEditorLanguageServiceUseSessionSource).toContain(
      'createSourceEditorLanguageServiceSession'
    )
    expect(sourceEditorLanguageServiceUseSessionSource).toContain(
      "editorState.mode === 'document'"
    )
    expect(sourceEditorLanguageServiceUseSessionSource).toContain('closeWorkspaceDocuments()')
    expect(sourceEditorLanguageServiceUseSessionSource).toContain('currentSession.syncDocument')
    expect(sourceEditorLanguageServiceUseSessionSource).toContain('workspace: editorState.workspace')
    expect(lspSyncSource).toContain(
      'const document = sourceLensLanguageContext?.document ?? sourcePaneState.document'
    )
    expect(lspSyncSource).toContain('document')
  })
})
