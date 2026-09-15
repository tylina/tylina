import { readFileSync } from 'node:fs'

import { describe, expect, test } from 'vitest'

import { createLayoutTestPaths, readRendererStyles } from './helpers'

const paths = createLayoutTestPaths()

describe('Typst preview layout CSS: surface layout', () => {
  test('bounds the editor row to the window when sidebar content is taller', () => {
    const styles = readRendererStyles(paths)

    expect(styles).toMatch(
      /\.app \{[\s\S]*grid-template-rows: minmax\(0, 1fr\);[\s\S]*height: 100%;/
    )
    expect(styles).toMatch(
      /\.editorShell \{[\s\S]*min-width: 0;[\s\S]*min-height: 0;[\s\S]*height: 100%;/
    )
    expect(styles).toMatch(
      /\.workspaceSidebar \{[\s\S]*min-height: 0;[\s\S]*height: 100%;/
    )
  })

  test('keeps rendered SVG pages flush with the viewport except page gaps', () => {
    const styles = readRendererStyles(paths)
    const previewPaneSource = readFileSync(paths.previewPanePath, 'utf8')
      .replace(/\r\n?/g, '\n')
    const previewGeometrySource = readFileSync(paths.previewGeometryPath, 'utf8')
    const previewStackRule =
      styles.match(/(?:^|\n)\.typstPreviewStack \{[^}]+\}/)?.[0] ?? ''

    expect(styles).toMatch(
      /\.documentSurface\[data-preview-kind='typst'\] \{[\s\S]*padding: 0;/
    )
    expect(styles).toMatch(/\.documentSurface \{[\s\S]*overflow-x: hidden;/)
    expect(styles).toMatch(/\.documentSurface \{[\s\S]*overflow-y: auto;/)
    expect(styles).toMatch(/\.documentSurface \{[\s\S]*overflow-anchor: none;/)
    expect(styles).toMatch(/\.typstPreviewStack \{[\s\S]*position: relative;[\s\S]*width: 100%;/)
    expect(previewStackRule).not.toContain('min-height:')
    expect(styles).toMatch(/\.typstPage \{[\s\S]*position: absolute;/)
    expect(styles.match(/\.typstPage \{[^}]+\}/)?.[0] ?? '').not.toContain('z-index:')
    expect(styles).toMatch(/\.typstIncrementalSvgRoot \{[\s\S]*width: 100%;/)
    expect(styles).toMatch(
      /\.typstIncrementalSvgRoot \.typst-page \{[\s\S]*contain: strict;[\s\S]*content-visibility: auto;/
    )
    expect(previewPaneSource).toContain('createTypstPreviewDocumentSize(svgPages)')
    expect(previewPaneSource).toContain('createTypstPageOverlayStyle({')
    expect(previewGeometrySource).toContain('pageOffset.y + page.pageSize.height')
    expect(previewGeometrySource).toContain(
      'top: `${(pageOffset.y / documentSize.height) * 100}%`'
    )
    expect(styles).not.toContain('.typstPage:not(:last-child)')
    expect(styles).not.toContain('margin-bottom: calc(100% * var(--typst-page-gap-width-ratio, 0));')
    expect(styles).not.toContain(".typstPage:not(:last-child)::after")
    expect(styles).not.toMatch(
      /\.typst(?:Page|Preview)[^{]*\{[^}]*height: 8px;/
    )
    expect(styles).not.toContain('max-width: calc(100vw - 32px);')
    expect(styles).not.toContain('width: 100vw;')
    expect(styles).not.toContain('margin: 0 auto 12px;')
  })

  test('uses an editing cursor across Document while preserving control semantics', () => {
    const styles = readRendererStyles(paths)
    const previewStyles =
      styles.match(/\.documentSurface\[data-preview-kind='typst'\] \{[^}]+\}/)?.[0] ?? ''
    const controlStyles =
      styles.match(
        /\.documentSurface\[data-preview-kind='typst'\] :where\([\s\S]+?\) \{[^}]+\}/
      )?.[0] ?? ''

    expect(previewStyles).toContain('cursor: text;')
    expect(controlStyles).toContain("button,")
    expect(controlStyles).toContain("[role='toolbar']")
    expect(controlStyles).toContain("[data-document-interactive='true']")
    expect(controlStyles).toContain('cursor: default;')
    expect(styles).toMatch(
      /textarea:not\(:disabled\):not\(\[readonly\]\)[\s\S]+?\{[\s\S]*cursor: text;/
    )
  })

  test('fits one editable paper page inside Slides Mode without changing normal scrolling', () => {
    const styles = readRendererStyles(paths)
    const previewPaneSource = readFileSync(paths.previewPanePath, 'utf8')
    const documentPreambleAreaSource = readFileSync(paths.documentPreambleAreaPath, 'utf8')

    expect(styles).toMatch(
      /\.documentSurface\[data-slides-mode='true'\] \{[\s\S]*overflow: hidden;[\s\S]*flex-direction: column;/
    )
    expect(styles).toMatch(
      /\.documentSurface\[data-slides-mode='true'\] \.documentPreviewStage \{[\s\S]*container-type: size;[\s\S]*place-items: center;/
    )
    expect(styles).toMatch(
      /\.documentSurface\[data-slides-mode='true'\] \.documentPreambleArea \{[\s\S]*max-height: 50%;/
    )
    expect(styles).toMatch(
      /\.documentSurface:not\(\[data-slides-mode='true'\]\)[\s\S]*\.monaco-scrollable-element[\s\S]*> \.scrollbar \{[\s\S]*display: none !important;/
    )
    expect(documentPreambleAreaSource).toContain("vertical: 'auto'")
    expect(documentPreambleAreaSource).toContain(
      'verticalScrollbarSize: TYLINA_MONACO_SCROLLBAR_SIZE_PX'
    )
    expect(styles).toMatch(
      /\.documentPreambleMonaco \.monaco-scrollable-element > \.scrollbar > \.slider \{[\s\S]*border-radius: 999px;[\s\S]*background: var\(--tylina-scrollbar\);/
    )
    expect(documentPreambleAreaSource).toContain('revealPositionInCenterIfOutsideViewport')
    expect(styles).toMatch(
      /\.documentSurface\[data-slides-mode='true'\] \.typstPreviewStack \{[\s\S]*100cqw[\s\S]*100cqh[\s\S]*background: #fff;[\s\S]*box-shadow:/
    )
    expect(previewPaneSource).toContain('visibleSvgPages.map((page) =>')
    expect(previewPaneSource).toContain('createTypstSlidesSvgRootStyle({')
    expect(previewPaneSource).toContain('createTypstSlidesPageOverlayStyle()')
  })

  test('contains portrait Presenter pages inside audience and speaker viewports', () => {
    const styles = readRendererStyles(paths)
    const audienceRule =
      styles.match(/(?:^|\n)\.presenterAudience,[\s\S]+?\n\}/)?.[0] ?? ''
    const audiencePageRule =
      styles.match(/(?:^|\n)\.presenterAudiencePage \{[^}]+\}/)?.[0] ?? ''
    const currentSlideRule =
      styles.match(/(?:^|\n)\.presenterCurrentSlide \{[^}]+\}/)?.[0] ?? ''
    const currentPageRule =
      styles.match(/(?:^|\n)\.presenterCurrentSlide img \{[^}]+\}/)?.[0] ?? ''

    expect(audienceRule).toContain('grid-template-columns: minmax(0, 1fr);')
    expect(audienceRule).toContain('grid-template-rows: minmax(0, 1fr);')
    expect(audiencePageRule).toContain('min-width: 0;')
    expect(audiencePageRule).toContain('min-height: 0;')
    expect(audiencePageRule).toContain('object-fit: contain;')
    expect(currentSlideRule).toContain('grid-template-columns: minmax(0, 1fr);')
    expect(currentSlideRule).toContain('grid-template-rows: minmax(0, 1fr);')
    expect(currentPageRule).toContain('min-width: 0;')
    expect(currentPageRule).toContain('min-height: 0;')
    expect(currentPageRule).toContain('object-fit: contain;')
  })

  test('keeps Electron remote debugging behind a dev-only environment switch', () => {
    const mainSource = readFileSync(paths.mainIndexPath, 'utf8')

    expect(mainSource).toContain('TYLINA_ELECTRON_REMOTE_DEBUGGING_PORT')
    expect(mainSource).toContain("app.commandLine.appendSwitch('remote-debugging-port'")
    expect(mainSource).toContain('if (isDev && remoteDebuggingPort)')
  })

  test('does not pin rendered Typst pages to their intrinsic point width', () => {
    const appSource = (readFileSync(paths.appPath, 'utf8') + readFileSync(paths.appSurfacePath, 'utf8'))

    expect(appSource).not.toContain('style={{ width: page.pageSize.width }}')
  })

  test('keeps typst.ts semantic HTML layer out of the visible document rendering path', () => {
    const styles = readRendererStyles(paths)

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

  test('renders inactive Source/Split active ranges as Monaco decorations, not active editor focus', () => {
    const styles = readRendererStyles(paths)
    const monacoSourceEditorUiSource = readFileSync(paths.monacoSourceEditorUiPath, 'utf8')

    expect(monacoSourceEditorUiSource).toContain('activeRangeDecorationsRef')
    expect(monacoSourceEditorUiSource).toContain('createDecorationsCollection')
    expect(monacoSourceEditorUiSource).toContain('applyMonacoActiveSourceRangeDecoration')
    expect(monacoSourceEditorUiSource).toContain('createMonacoActiveSourceRangeDecorations')
    expect(monacoSourceEditorUiSource).toContain("inlineClassName: 'tylinaActiveSourceRange'")
    expect(monacoSourceEditorUiSource).toContain("className: 'tylinaActiveSourceRangeLine'")
    expect(monacoSourceEditorUiSource).toContain("beforeContentClassName: 'tylinaInactiveSourceCaret'")
    expect(monacoSourceEditorUiSource).not.toContain('showIfCollapsed: true')
    expect(monacoSourceEditorUiSource).toContain('activeRangeDecorations.clear()')
    expect(styles).toContain('.monacoSourceEditor .tylinaActiveSourceRange')
    expect(styles).toContain('.monacoSourceEditor .tylinaActiveSourceRangeLine')
    expect(styles).toContain('.monacoSourceEditor .tylinaInactiveSourceCaret')
    expect(styles).toContain('margin-right: -2px;')
    expect(styles).not.toContain('margin-left: -1px;')
  })

  test('keeps selected source ranges visible when Source or Split mode opens', () => {
    const monacoSourceEditorUiSource = readFileSync(paths.monacoSourceEditorUiPath, 'utf8')

    expect(monacoSourceEditorUiSource).toContain('revealRangeInCenterIfOutsideViewport')
    expect(monacoSourceEditorUiSource).toContain('model.getPositionAt')
  })

  test('moves one stable Document caret track and fades it from solid to clear', () => {
    const styles = readRendererStyles(paths)
    const documentPreambleAreaSource = readFileSync(paths.documentPreambleAreaPath, 'utf8')
    const appSource = (readFileSync(paths.appPath, 'utf8') + readFileSync(paths.appSurfacePath, 'utf8'))
    const monacoSourceEditorUiSource = readFileSync(paths.monacoSourceEditorUiPath, 'utf8')
    const sourceLensEditorSource = readFileSync(paths.sourceLensMonacoEditorUiPath, 'utf8')
    const caretTrackRule =
      styles.match(/(?:^|\n)\.sourceCaret \{[^}]+\}/)?.[0] ?? ''
    const smoothCaretTrackRule =
      styles.match(
        /(?:^|\n)\.app\[data-smooth-caret-animation='true'\] \.sourceCaret \{[^}]+\}/
      )?.[0] ?? ''
    const caretPulseRule =
      styles.match(/(?:^|\n)\.sourceCaretPulse \{[^}]+\}/)?.[0] ?? ''
    const caretLayerRule =
      styles.match(
        /(?:^|\n)\.sourceCaretPulse,\n\.sourceCaretContinuity \{[^}]+\}/
      )?.[0] ?? ''
    const caretContinuityRules = [
      ...styles.matchAll(/(?:^|\n)\.sourceCaretContinuity \{[^}]+\}/g)
    ]
    const caretContinuityRule = caretContinuityRules.at(-1)?.[0] ?? ''
    const caretBlinkKeyframes =
      styles.match(/@keyframes sourceCaretBlink \{[\s\S]+?\n\}/)?.[0] ?? ''

    expect(caretTrackRule).not.toContain('animation:')
    expect(caretTrackRule).not.toContain('transition:')
    expect(caretTrackRule).not.toContain('background:')
    expect(caretTrackRule).not.toContain('mix-blend-mode:')
    expect(caretTrackRule).not.toContain('transform:')
    expect(smoothCaretTrackRule).toContain('transition:')
    expect(smoothCaretTrackRule).toContain('left 90ms')
    expect(smoothCaretTrackRule).toContain('top 90ms')
    expect(caretPulseRule).toContain('width: 2px;')
    expect(caretPulseRule).toContain('background: #ffffff;')
    expect(caretPulseRule).toContain('mix-blend-mode: difference;')
    expect(caretContinuityRule).toContain('width: 0.5px;')
    expect(caretContinuityRule).toContain(
      'background: rgba(127, 127, 127, 0.78);'
    )
    expect(caretContinuityRule).not.toContain('mix-blend-mode:')
    expect(caretLayerRule).toContain(
      'transform: translateX(-50%) scaleY(1.12);'
    )
    expect(caretLayerRule).toContain(
      'animation: sourceCaretBlink 1.05s linear infinite;'
    )
    expect(caretBlinkKeyframes).toMatch(/0%,[\s\S]*35%[\s\S]*opacity: 1;/)
    expect(caretBlinkKeyframes).toMatch(/85%,[\s\S]*100%[\s\S]*opacity: 0;/)
    expect(styles).toContain('@media (prefers-reduced-motion: reduce)')
    expect(styles).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*\.monaco-editor \.cursors-layer > \.cursor[\s\S]*animation: none !important;[\s\S]*transition: none !important;/
    )
    expect(appSource).toContain('data-smooth-caret-animation=')
    for (const editorSource of [
      monacoSourceEditorUiSource,
      sourceLensEditorSource,
      documentPreambleAreaSource
    ]) {
      expect(editorSource).toContain('...TYLINA_MONACO_CARET_ANIMATION_OPTIONS')
    }
  })

  test('uses one global scrollbar treatment and lets Source widgets overflow Split', () => {
    const styles = readRendererStyles(paths)
    const monacoSourceEditorUiSource = readFileSync(paths.monacoSourceEditorUiPath, 'utf8')

    expect(styles).toMatch(
      /\* \{[\s\S]*scrollbar-color: var\(--tylina-scrollbar\) transparent;[\s\S]*scrollbar-width: thin;/
    )
    expect(styles).toContain('*::-webkit-scrollbar')
    expect(styles).toContain('*::-webkit-scrollbar-thumb')
    expect(styles).toContain('.tylinaMonacoOverflowWidgets')
    expect(styles).toMatch(
      /\.tylinaMonacoOverflowWidgets \{[\s\S]*background-color: transparent !important;/
    )
    expect(monacoSourceEditorUiSource).toContain('createMonacoOverflowWidgetsHost')
    expect(monacoSourceEditorUiSource).toContain('overflowWidgetsDomNode: overflowWidgetsHost.domNode')
    expect(monacoSourceEditorUiSource).toContain('fixedOverflowWidgets: true')
    expect(monacoSourceEditorUiSource).toContain('overflowWidgetsHost.dispose()')
  })

  test('keeps focused completion text on the normal Monaco foreground', () => {
    const monacoTypstConfigSource = readFileSync(paths.monacoTypstConfigPath, 'utf8')

    expect(monacoTypstConfigSource).toContain(
      "'editorSuggestWidget.selectedForeground': '#20242A'"
    )
    expect(monacoTypstConfigSource).toContain(
      "'editorSuggestWidget.selectedForeground': '#F3F4F6'"
    )
  })

  test('renders Source Lens as one lightweight frame without a nested focus frame', () => {
    const styles = readRendererStyles(paths)
    const previewPaneSource = readFileSync(paths.previewPanePath, 'utf8')
      .replace(/\r\n?/g, '\n')
    const sourceLensOverlayHostSource = readFileSync(
      paths.sourceLensOverlayHostPath,
      'utf8'
    )
    const sourceLensEditorSource = readFileSync(paths.sourceLensMonacoEditorUiPath, 'utf8')
    const ownedToolCaretRule =
      styles.match(
        /\.sourceLens\[data-source-lens-owned-tool-active='true'\][\s\S]+?\n\}/
      )?.[0] ?? ''

    expect(styles).toMatch(/\.sourceLens \{[\s\S]*border: 0\.5px solid var\(--tylina-border\);/)
    expect(styles).toMatch(/\.sourceLens \{[\s\S]*padding: 4px 6px;/)
    expect(styles).not.toContain('.sourceLens:focus-within')
    expect(styles).not.toContain('.sourceLensMonacoEditor:focus-within')
    expect(styles).toMatch(
      /\.sourceLens\[data-source-lens-owned-tool-active='true'\][\s\S]*\.cursors-layer[\s\S]*visibility: visible !important;/
    )
    expect(styles).toContain(
      'animation: sourceCaretBlink 1.05s linear infinite;'
    )
    expect(styles).not.toContain('@keyframes tylina-source-lens-owned-tool-caret-blink')
    expect(ownedToolCaretRule).not.toContain('animation: none !important;')
    expect(sourceLensOverlayHostSource).toContain(
      'hasOwnedToolFocus={sourceLensOwnedToolActive}'
    )
    expect(previewPaneSource).toContain(
      'sourceLensDraft.range.start.offset === sourceLensDraft.range.end.offset'
    )
    expect(previewPaneSource).toContain('? []\n                : overlaySelectionBoxes')
    expect(sourceLensEditorSource).not.toContain('editContext: false')
    expect(sourceLensEditorSource).toContain("lineNumbers: 'off'")
    expect(sourceLensEditorSource).toContain('lineNumbersMinChars: 0')
  })

  test('delegates collapsed source feedback resolution to the DocumentTarget-aware helper', () => {
    const renderedFeedbackSource = readFileSync(paths.renderedSourceFeedbackPath, 'utf8')
    const mappingStart = renderedFeedbackSource.indexOf(
      'const renderedMappingPromise = shouldResolveSelection'
    )
    const mappingSource = renderedFeedbackSource.slice(
      mappingStart,
      renderedFeedbackSource.indexOf(
        'return () => {\n      cancelled = true',
        mappingStart
      )
    )

    expect(mappingStart).toBeGreaterThan(0)
    expect(renderedFeedbackSource).toContain('resolveDocumentCollapsedSourceFeedback')
    expect(mappingSource).toContain('resolveDocumentCollapsedSourceFeedback')
    expect(mappingSource).toContain('applyDocumentCaretMappingResult')
    expect(mappingSource).not.toContain('pickDocumentStructureFallbackRange')
    expect(mappingSource).not.toContain('selectionLadderForSourceRange')
    expect(mappingSource).not.toContain("kind: 'structure-selection'")
  })
})
