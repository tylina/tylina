import { readFileSync } from 'node:fs'

import { describe, expect, test } from 'vitest'

import { createLayoutTestPaths, readRendererStyles } from './helpers'

const paths = createLayoutTestPaths()

describe('Typst preview layout CSS: document editing', () => {
  test('makes the provider-backed caret blink without a hard-coded height', () => {
    const styles = readRendererStyles(paths)
    const sourceCaretRule = styles.match(/\.sourceCaret \{[^}]+\}/)?.[0] ?? ''

    expect(styles).toContain('animation: sourceCaretBlink 1.05s ease-in-out infinite;')
    expect(styles).toContain('@keyframes sourceCaretBlink')
    expect(sourceCaretRule).not.toContain('height: 20px;')
  })

  test('centers the provider-backed caret on the mapped insertion x coordinate', () => {
    const styles = readRendererStyles(paths)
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
    const styles = readRendererStyles(paths)
    const appSource = readFileSync(paths.appPath, 'utf8')
    const previewPaneSource = readFileSync(paths.previewPanePath, 'utf8')
    const sourcePaneUiSource = readFileSync(paths.sourcePaneUiPath, 'utf8')
    const monacoSourceEditorUiSource = readFileSync(paths.monacoSourceEditorUiPath, 'utf8')
    const monacoSourceEditorLanguageProvidersSource = readFileSync(
      paths.monacoSourceEditorLanguageProvidersPath,
      'utf8'
    )
    const monacoTypstConfigSource = readFileSync(paths.monacoTypstConfigPath, 'utf8')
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

  test('routes document undo and redo shortcuts through shared editor history', () => {
    const appSource = readFileSync(paths.appPath, 'utf8')

    expect(appSource).toContain('applyEditorHistoryUndo')
    expect(appSource).toContain('applyEditorHistoryRedo')
    expect(appSource).toContain('isUndoShortcut')
    expect(appSource).toContain('isRedoShortcut')
  })

  test('routes collapsed label triggers through the provider before editing source', () => {
    const appSource = readFileSync(paths.appPath, 'utf8')
    const targetResolutionSource = readFileSync(paths.documentTargetResolutionPath, 'utf8')

    expect(appSource).toContain('useDocumentTargetResolution')
    expect(appSource).toContain('resolveLabelAttachTrigger')
    expect(appSource).toContain("event.key === '<'")
    expect(targetResolutionSource).toContain('createLabelAttachTargetSourceLensDraft')
    expect(targetResolutionSource).toContain('labelAttachTargetForSourceOffset')
    expect(targetResolutionSource).toContain("applyDocumentTextInput(currentState, '<')")
  })

  test('routes document expand and shrink selection through provider-backed selection ladder ranges', () => {
    const appSource = readFileSync(paths.appPath, 'utf8')
    const documentKeyboardShortcutsSource = readFileSync(
      paths.documentKeyboardShortcutsPath,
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
      "isSelectionLadderShortcut(event, platform, 'ArrowRight')"
    )
    expect(documentKeyboardShortcutsSource).toContain(
      "isSelectionLadderShortcut(event, platform, 'ArrowLeft')"
    )
    expect(documentKeyboardShortcutsSource).not.toContain(
      "event.shiftKey && isPrimaryModifier(event) && event.key === 'ArrowUp'"
    )
    expect(documentKeyboardShortcutsSource).not.toContain(
      "event.shiftKey && isPrimaryModifier(event) && event.key === 'ArrowDown'"
    )
    expect(appSource).toContain('pickNextSelectionLadderRange')
    expect(appSource).not.toContain('pickPreviousSelectionLadderRange')
    expect(appSource).not.toContain('source.indexOf(')
    expect(appSource).not.toContain(
      "event.altKey && !event.ctrlKey && !event.metaKey && event.key === 'ArrowUp'"
    )
  })

  test('keeps document keyboard focus when a structure selection unmounts the input bridge', () => {
    const previewPaneSource = readFileSync(paths.previewPanePath, 'utf8')

    expect(previewPaneSource).toContain('documentSurfaceRef')
    expect(previewPaneSource).toContain('hasDocumentSelectionFeedback')
    expect(previewPaneSource).toContain('documentSurface.focus({ preventScroll: true })')
    expect(previewPaneSource).toMatch(
      /!activeInputBridgePlacement[\s\S]*hasDocumentSelectionFeedback[\s\S]*documentSurface\.focus\(\{ preventScroll: true \}\)/
    )
  })

  test('routes IME composition commits through the document source edit path without keydown pollution', () => {
    const appSource = readFileSync(paths.appPath, 'utf8')
    const previewPaneSource = readFileSync(paths.previewPanePath, 'utf8')
    const documentInputHandlersSource = readFileSync(paths.documentInputHandlersPath, 'utf8')
    const documentInputSource = `${appSource}\n${previewPaneSource}\n${documentInputHandlersSource}`
    const documentKeyboardShortcutsSource = readFileSync(
      paths.documentKeyboardShortcutsPath,
      'utf8'
    )

    expect(documentInputSource).toContain('applyDocumentCompositionCancel')
    expect(documentInputHandlersSource).toContain('applyDocumentCompositionCommit')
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
    expect(documentInputHandlersSource).toContain('extractDocumentInputBridgeText')
    expect(documentInputHandlersSource).toContain('extractDocumentCompositionEndText')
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
    const styles = readRendererStyles(paths)
    const documentInputBridgeSource = readFileSync(paths.documentInputBridgePath, 'utf8')
    const previewPaneSource = readFileSync(paths.previewPanePath, 'utf8')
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

  test('only retains document input bridge placement for pending source edits', () => {
    const previewPaneSource = readFileSync(paths.previewPanePath, 'utf8')
    const documentPaneSource = readFileSync(paths.documentPanePath, 'utf8')

    expect(previewPaneSource).toContain('createDocumentInputBridgePlacement')
    expect(previewPaneSource).toContain('preserveInputBridgePlacement')
    expect(previewPaneSource).toContain('retainedInputBridgePlacementRef')
    expect(previewPaneSource).toContain(
      'inputBridgePlacement ?? retainedInputBridgePlacement'
    )
    expect(documentPaneSource).toContain('Boolean(state.pendingSourcePatch)')
    expect(documentPaneSource).toContain(
      "state.pendingSourcePatch?.kind !== 'source-lens-preview'"
    )
    expect(previewPaneSource).not.toContain('lastInputBridgePlacementRef')
  })

  test('keeps the native input bridge mounted during IME composition remap gaps', () => {
    const previewPaneSource = readFileSync(paths.previewPanePath, 'utf8')

    expect(previewPaneSource).toContain('compositionInputBridgePlacement')
    expect(previewPaneSource).toContain(
      'setCompositionInputBridgePlacement(activeInputBridgePlacement)'
    )
    expect(previewPaneSource).toContain('activeInputBridgePlacement')
    expect(previewPaneSource).toContain('const activeInputBridgePlacement = isInputBridgeComposing')
    expect(previewPaneSource).toContain('? (compositionInputBridgePlacement ?? inputBridgePlacement)')
    expect(previewPaneSource).toContain('inputBridgePlacement ?? retainedInputBridgePlacement')
  })

  test('renders composition preedit through a rollback-only Typst draft instead of bridge text', () => {
    const styles = readRendererStyles(paths)
    const appSource = readFileSync(paths.appPath, 'utf8')
    const previewPaneSource = readFileSync(paths.previewPanePath, 'utf8')
    const documentInputHandlersSource = readFileSync(paths.documentInputHandlersPath, 'utf8')
    const documentInputSource = `${appSource}\n${previewPaneSource}\n${documentInputHandlersSource}`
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
    expect(documentInputHandlersSource).toContain('nativeEvent.isComposing')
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
    const appSource = readFileSync(paths.appPath, 'utf8')
    const documentKeyboardShortcutsSource = readFileSync(
      paths.documentKeyboardShortcutsPath,
      'utf8'
    )

    expect(appSource).toContain('applyDocumentSelectionMove')
    expect(appSource).toContain('if (isDocumentArrowKey(event.key))')
    expect(appSource).toContain('event.shiftKey')
    expect(documentKeyboardShortcutsSource).toContain("key === 'ArrowUp'")
    expect(documentKeyboardShortcutsSource).toContain("? 'up'")
  })

  test('routes plain document arrow movement through provider document target resolution', () => {
    const appSource = readFileSync(paths.appPath, 'utf8')
    const targetResolutionSource = readFileSync(paths.documentTargetResolutionPath, 'utf8')

    expect(appSource).toContain('useDocumentTargetResolution')
    expect(targetResolutionSource).toContain('documentTargetForSourceOffset')
    expect(targetResolutionSource).toContain('createDocumentCaretMoveTargetRange')
    expect(targetResolutionSource).toContain('createDocumentTargetMoveIntent')
    expect(targetResolutionSource).toContain('applyDocumentTargetMoveIntent')
    expect(targetResolutionSource).not.toContain('createDocumentTargetMoveRetryRange')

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
    const appSource = readFileSync(paths.appPath, 'utf8')
    const targetResolutionSource = readFileSync(paths.documentTargetResolutionPath, 'utf8')

    expect(appSource).toContain('resolveDocumentDeletion')
    expect(appSource).toContain('isDocumentWordBackspaceShortcut')
    expect(targetResolutionSource).toContain('createDocumentDeletionTargetContext')
    expect(targetResolutionSource).toContain('createDocumentDeletionTargetProbeRange')
    expect(targetResolutionSource).toContain('applyDocumentDeletionTargetResolution')
    expect(targetResolutionSource).toContain('context')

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
    expect(appSource.indexOf('if (isDocumentWordBackspaceShortcut(event)')).toBeLessThan(
      appSource.indexOf('event.altKey ||\n      event.ctrlKey ||\n      event.metaKey')
    )

    const deletionStart = targetResolutionSource.indexOf(
      'function resolveDocumentDeletion(\n    direction: DocumentDeletionDirection'
    )
    const deletionBlock = targetResolutionSource.slice(
      deletionStart,
      targetResolutionSource.indexOf('function resolveLabelAttachTrigger', deletionStart)
    )
    expect(deletionStart).toBeGreaterThan(0)
    expect(deletionBlock).toContain('offset: probeRange.start.offset')
    expect(deletionBlock).toContain('applyDocumentBackspace(currentState, granularity)')
    expect(deletionBlock).toContain('granularity')
    expect(deletionBlock).not.toContain('offset: sourceState.selectedSourceRange.start.offset')
  })

  test('routes document pointer drags through provider-backed source ranges', () => {
    const appSource = readFileSync(paths.appPath, 'utf8')
    const previewPaneSource = readFileSync(paths.previewPanePath, 'utf8')
    const pageInteractionsSource = readFileSync(paths.documentPageInteractionsPath, 'utf8')
    const documentPointerSource = `${appSource}\n${previewPaneSource}\n${pageInteractionsSource}`

    expect(appSource).toContain('useDocumentPageInteractions')
    expect(pageInteractionsSource).toContain('handlePreviewPageDragStart')
    expect(pageInteractionsSource).toContain('handlePreviewPageDragMove')
    expect(pageInteractionsSource).toContain('handlePreviewPageDragEnd')
    expect(pageInteractionsSource).toContain('handlePreviewPageDoubleClick')
    expect(pageInteractionsSource).toContain('handlePreviewPageShiftClick')
    expect(previewPaneSource).toContain('onPageDoubleClick')
    expect(previewPaneSource).toContain('onPageDragMove')
    expect(pageInteractionsSource).toContain('createSourceRangeBetweenSourceRanges')
    expect(pageInteractionsSource).toContain('applyDocumentDragSelection')
    expect(pageInteractionsSource).toContain('applyDocumentDoubleClickSelection')
    expect(pageInteractionsSource).toContain('applyDocumentShiftClickSelection')
    expect(pageInteractionsSource).toContain('documentDragRequestIdRef')
    expect(documentPointerSource).toContain('shiftKey')
    expect(previewPaneSource).toContain('onDoubleClick')
    expect(previewPaneSource).toContain('setPointerCapture')
    expect(previewPaneSource).toContain('onPointerMove')
    expect(previewPaneSource).toContain('onPointerUp')
    expect(pageInteractionsSource).toContain('resolveSourceRangeForPagePoint')
    expect(documentPointerSource).not.toContain('window.getSelection()')
    expect(documentPointerSource).not.toContain('.textContent')
  })

  test('uses the active preview snapshot when resolving document clicks from anchor drafts', () => {
    const pageInteractionsSource = readFileSync(paths.documentPageInteractionsPath, 'utf8')
    const resolverStart = pageInteractionsSource.indexOf('function resolveSourceRangeForPagePoint')
    const resolverSource = pageInteractionsSource.slice(
      resolverStart,
      pageInteractionsSource.indexOf('\n  }\n}', resolverStart)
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
    const pageInteractionsSource = readFileSync(paths.documentPageInteractionsPath, 'utf8')
    const clickStart = pageInteractionsSource.indexOf('function handlePreviewPagePoint')
    const clickSource = pageInteractionsSource.slice(
      clickStart,
      pageInteractionsSource.indexOf('  function resolveSourceRangeForPagePoint', clickStart)
    )

    expect(clickStart).toBeGreaterThan(0)
    expect(pageInteractionsSource).toContain('applyDocumentProviderMissPlaceholderAnchor')
    expect(clickSource).toContain(
      'return applyDocumentProviderMissPlaceholderAnchor(currentState)'
    )
    expect(clickSource).toContain('applySelectedSourceRange(currentState, range)')
  })

  test('keeps document surface focus handling from blocking page point mapping', () => {
    const previewPaneSource = readFileSync(paths.previewPanePath, 'utf8')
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
    const appSource = readFileSync(paths.appPath, 'utf8')
    const documentInputHandlersSource = readFileSync(paths.documentInputHandlersPath, 'utf8')

    expect(documentInputHandlersSource).toContain('applyDocumentCut')
    expect(documentInputHandlersSource).toContain('createSelectedSourceText')
    expect(appSource).toContain('canCutDocument')
    expect(appSource).toContain('handleDocumentCopy')
    expect(appSource).toContain('handleDocumentCut')
    expect(appSource).toContain('onCopy')
    expect(appSource).toContain('onCut')
  })

  test('surfaces provider unavailable without enabling fake document intelligence', () => {
    const styles = readRendererStyles(paths)
    const appSource = readFileSync(paths.appPath, 'utf8')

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
    const styles = readRendererStyles(paths)
    const appSource = readFileSync(paths.appPath, 'utf8')
    const previewPaneSource = readFileSync(paths.previewPanePath, 'utf8')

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
})
