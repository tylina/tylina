import { readFileSync } from 'node:fs'

import { describe, expect, test } from 'vitest'

import { createLayoutTestPaths, readRendererStyles } from './helpers'

const paths = createLayoutTestPaths()

describe('Typst preview layout CSS: source lens', () => {
  test('keeps the active Document caret, selection, or lens visible while navigating pages', () => {
    const previewPaneSource = readFileSync(paths.previewPanePath, 'utf8')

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

  test('uses Monaco and Tinymist context for source lens editing', () => {
    const appSource = readFileSync(paths.appPath, 'utf8')
    const sourceLensControllerSource = readFileSync(paths.sourceLensControllerPath, 'utf8')
    const previewPaneSource = readFileSync(paths.previewPanePath, 'utf8')
    const sourceLensUiSource = readFileSync(paths.sourceLensUiPath, 'utf8')
    const sourceLensMonacoEditorUiSource = readFileSync(
      paths.sourceLensMonacoEditorUiPath,
      'utf8'
    )
    const sourceLensMonacoLanguageProvidersSource = readFileSync(
      paths.sourceLensMonacoLanguageProvidersPath,
      'utf8'
    )
    const sourceLensMonacoLanguageProviderCacheSource = readFileSync(
      paths.sourceLensMonacoLanguageProviderCachePath,
      'utf8'
    )
    const sourceLensMonacoSource = [
      sourceLensMonacoEditorUiSource,
      sourceLensMonacoLanguageProvidersSource,
      sourceLensMonacoLanguageProviderCacheSource
    ].join('\n')

    expect(sourceLensControllerSource).toContain('createSourceLensLanguageContextForDraft')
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

  test('renders source lens as an overlay backed by a temporary preview draft', () => {
    const styles = readRendererStyles(paths)
    const appSource = readFileSync(paths.appPath, 'utf8')
    const previewPaneSource = readFileSync(paths.previewPanePath, 'utf8')
    const sourceLensAppBridgeSource = readFileSync(paths.sourceLensAppBridgePath, 'utf8')
    const sourceLensControllerSource = readFileSync(paths.sourceLensControllerPath, 'utf8')
    const sourceLensUiSource = readFileSync(paths.sourceLensUiPath, 'utf8')
    const sourceLensMonacoEditorUiSource = readFileSync(
      paths.sourceLensMonacoEditorUiPath,
      'utf8'
    )
    const sourceLensStyleStart = sourceLensUiSource.indexOf('const sourceLensStyle')
    const sourceLensStyleEnd = sourceLensUiSource.indexOf(
      'useLayoutEffect',
      sourceLensStyleStart
    )
    const sourceLensStyleSource = sourceLensUiSource.slice(
      sourceLensStyleStart,
      sourceLensStyleEnd
    )
    const lensSource = `${appSource}\n${sourceLensAppBridgeSource}\n${sourceLensControllerSource}\n${previewPaneSource}\n${sourceLensUiSource}\n${sourceLensMonacoEditorUiSource}`

    expect(appSource).toContain('sourceLensDraft')
    expect(appSource).toContain('handleOpenSourceLens')
    expect(appSource).toContain('handleChangeSourceLensDraft')
    expect(appSource).toContain('handleCommitSourceLens')
    expect(appSource).toContain('handleCancelSourceLens')
    expect(sourceLensControllerSource).toContain('applySourceLensPreviewDraft')
    expect(sourceLensControllerSource).toContain('commitSourceLensPreviewDraft')
    expect(sourceLensControllerSource).toContain('cancelSourceLensPreviewDraft')
    expect(appSource).toContain('applyDocumentInsertLineBelow')
    expect(appSource).toContain('isDocumentInsertLineBelowShortcut')
    expect(sourceLensControllerSource).toContain('createSourceLensTriggerDraftForKey')
    expect(sourceLensAppBridgeSource).toContain('createInlineMathTriggerSourceLensDraft')
    expect(sourceLensAppBridgeSource).toContain('createCodeTriggerSourceLensDraft')
    expect(sourceLensAppBridgeSource).toContain('createReferenceTriggerSourceLensDraft')
    expect(sourceLensControllerSource).toContain('createDocumentTargetSourceLensDraft')
    expect(sourceLensControllerSource).toContain('createLabelTriggerSourceLensDraft')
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
    expect(sourceLensStyleSource).toContain('`${SOURCE_LENS_DOCUMENT_MARGIN_PX}px`')
    expect(sourceLensStyleSource).not.toContain('`${anchor.leftPercent}%`')
    expect(lensSource).toContain(
      'sourceLensLayout?.verticalPlacement ?? anchor.verticalPlacement'
    )
    expect(sourceLensControllerSource).toContain(
      "editorState.pendingSourcePatch?.kind === 'source-lens-preview'"
    )
    expect(appSource).toContain('shouldShowCompileNotice')
    expect(appSource).not.toContain('!(sourceLensDraft && hasSourceLensPreviewDraft)')
    expect(lensSource).toContain("key === 'Escape'")
    expect(lensSource).not.toContain('dangerouslySetInnerHTML={{ __html: sourceLensDraft')
    expect(styles).toContain('.sourceLensButton')
    expect(styles).toContain('.sourceLens')
    expect(styles).toContain('.sourceLensMonacoEditor')
    expect(styles).not.toContain('.sourceLensError')
    expect(styles).toContain('box-sizing: border-box;')
    expect(styles).toContain('min-width: 0;')
    expect(styles).toContain('--source-lens-max-width')
    expect(styles).not.toContain(".sourceLens[data-source-lens-vertical='above']")
  })

  test('keeps source lens UI compact with adjacent circular icon actions', () => {
    const styles = readRendererStyles(paths)
    const sourceLensUiSource = readFileSync(paths.sourceLensUiPath, 'utf8')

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
    const appSource = readFileSync(paths.appPath, 'utf8')
    const sourceLensControllerSource = readFileSync(paths.sourceLensControllerPath, 'utf8')
    const sourceLensUiSource = readFileSync(paths.sourceLensUiPath, 'utf8')
    const sourceLensMonacoEditorUiSource = readFileSync(
      paths.sourceLensMonacoEditorUiPath,
      'utf8'
    )

    expect(sourceLensControllerSource).toContain('sourceLensPendingFinish')
    expect(sourceLensControllerSource).toContain('requestSourceLensFinish')
    expect(sourceLensControllerSource).toContain('setSourceLensPendingFinish(true)')
    expect(sourceLensControllerSource).toContain('sourceLensExitMoveDirectionRef')
    expect(sourceLensControllerSource).toContain('sourceLensExitMoveRequestRef')
    expect(sourceLensControllerSource).toContain(
      "exitDirection ?? sourceLensExitMoveDirectionRef.current ?? 'down'"
    )
    expect(appSource).toContain(
      'resolveDocumentTargetMoveFromStateRef.current = resolveDocumentTargetMoveFromState'
    )
    expect(sourceLensControllerSource).toContain('resolveDocumentTargetMoveFromStateRef')
    expect(sourceLensControllerSource).toContain('canCommitSourceLensDraft')
    expect(sourceLensControllerSource).toContain('handleCommitSourceLens(direction)')
    expect(sourceLensControllerSource).toContain('sourceLensError')
    expect(sourceLensControllerSource).toContain('handleCancelSourceLens()')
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
    const sourceLensControllerSource = readFileSync(paths.sourceLensControllerPath, 'utf8')
    const openDraftStart = sourceLensControllerSource.indexOf('function openSourceLensDraft')
    const openDraftEnd = sourceLensControllerSource.indexOf(
      'function updatePendingAnchoredSourceLensTrigger'
    )
    const openDraftSource = sourceLensControllerSource.slice(openDraftStart, openDraftEnd)

    expect(openDraftStart).toBeGreaterThan(0)
    expect(openDraftEnd).toBeGreaterThan(openDraftStart)
    expect(openDraftSource).toContain('createLanguageVersionedSourceLensDraft(triggerDraft)')
    expect(openDraftSource).not.toContain('applySourceLensPreviewDraft')
  })

  test('keeps anchored source lens trigger replacement range separate from placeholder state', () => {
    const sourceLensControllerSource = readFileSync(paths.sourceLensControllerPath, 'utf8')

    expect(sourceLensControllerSource).toContain(
      '{ range: pendingAnchoredSourceLensTrigger.range }'
    )
    expect(sourceLensControllerSource).not.toContain(
      '!isSameSourceRange(editorState.selectedSourceRange, pendingAnchoredSourceLensTrigger.range)'
    )
  })

  test('restores the Document input bridge focus after source lens finish', () => {
    const appSource = readFileSync(paths.appPath, 'utf8')
    const sourceLensControllerSource = readFileSync(paths.sourceLensControllerPath, 'utf8')
    const previewPaneSource = readFileSync(paths.previewPanePath, 'utf8')
    const documentPreviewSource = `${appSource}\n${previewPaneSource}`

    expect(appSource).toContain('sourceLensFocusReturnRequest')
    expect(sourceLensControllerSource).toContain('setSourceLensFocusReturnRequest')
    expect(appSource).toContain('documentFocusRequest={')
    expect(appSource).toContain(
      'sourceLensFocusReturnRequest + symbolPaletteController.documentFocusRequest'
    )
    expect(previewPaneSource).toContain('documentFocusRequest?: number')
    expect(previewPaneSource).toContain('documentFocusRequest > 0')
    expect(documentPreviewSource).toMatch(
      /documentFocusRequest[\s\S]*inputBridge\.focus\(\{ preventScroll: true \}\)/
    )
  })

  test('restores the source lens anchor selection when cancelling without a preview draft', () => {
    const sourceLensControllerSource = readFileSync(paths.sourceLensControllerPath, 'utf8')

    expect(sourceLensControllerSource).toContain('restoreSourceLensAnchorSelection')
    expect(sourceLensControllerSource).toContain(
      'const restoredRangeState = applySelectedSourceRange(cancelledState, sourceLensDraft.range)'
    )
    expect(sourceLensControllerSource).toContain(
      'applySelectedRenderedSelectionBoxes(restoredRangeState, sourceLensDraft.anchorBoxes)'
    )
  })

  test('routes Enter on document selections to source lens instead of document newline insertion', () => {
    const appSource = readFileSync(paths.appPath, 'utf8')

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
    const appSource = readFileSync(paths.appPath, 'utf8')

    const enterBranch = appSource.indexOf("if (event.key === 'Enter')")
    const enterBranchSource = appSource.slice(enterBranch, appSource.indexOf("if (isDocumentArrowKey(event.key))"))
    const documentTargetLensBranch = enterBranchSource.indexOf(
      'openDocumentTargetSourceLensDraft()'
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
    const sourceLensControllerSource = readFileSync(paths.sourceLensControllerPath, 'utf8')

    expect(sourceLensControllerSource).toContain('openDocumentTargetSourceLensDraft')
    expect(sourceLensControllerSource).toMatch(
      /useEffect\(\(\) => \{[\s\S]*openDocumentTargetSourceLensDraft\(\)[\s\S]*documentInvisibleSourceTarget[\s\S]*documentProviderCoarseTarget/
    )
  })
})
