import { describe, expect, test, vi } from 'vitest'

import {
  TYLINA_RENDERED_EVENT,
  applyDocumentDragSelection,
  applyDocumentDoubleClickSelection,
  applyDocumentEmptySourcePlaceholderAnchor,
  applyDocumentCaretMove,
  applyDocumentStructureSelectionRange,
  applyDocumentTargetMoveIntent,
  applyDocumentSelectionMove,
  applyIncrementalSvgRenderResult,
  activateDocumentEditingSurface,
  activateSourceEditingSurface,
  applySourceEditorSelection,
  applyRenderedSvgPages,
  applySelectedRenderedPositions,
  applySelectedRenderedSelectionBoxes,
  applySelectedSourceRange,
  applySourceLensPreviewDraft,
  cancelSourceLensPreviewDraft,
  canApplyResolvedDocumentDragSelection,
  canApplyDocumentTargetMoveResolution,
  canResolveSelectedRenderedCaret,
  canResolveSelectedRenderedSelection,
  createCompileErrorSummary,
  createEditorCompileRequestKey,
  createEditorCompileWorkspace,
  createDocumentCaretMoveTargetRange,
  createDocumentSelectionMoveTargetRange,
  createDocumentTargetMoveContext,
  createDocumentTargetMoveIntent,
  createDocumentTargetMoveWorkspace,
  createSourceSelectionForRange,
  createSourceRangeForSelection,
  createPagePointFromClientPoint,
  createPageOverlayCaretBox,
  createPageOverlayPoint,
  createPageOverlaySelectionBox,
  createSourceLensOverlayAnchor,
  createRenderedSelectionBoxes,
  createRenderedHitForPagePoint,
  createInitialEditorState,
  createInitialLoadingEditorState,
  openEditorSourceFile,
  createRenderedEventDetail,
  createSelectedSourceText,
  createSelectedWorkspaceSourceText,
  createSourcePaneState,
  createSourcePaneSelectionScrollTop,
  createSourceRangeBetweenSourceRanges,
  createTestModeSnapshot,
  emitRenderedEvent,
  initialSource,
  markEditorCompileFailed,
  markEditorCompiling,
  applySelectionLadderExpansion,
  applySelectionLadderShrink,
  setEditorMode,
  switchEditorWorkspaceMainFile,
} from '../../../src/editor/state'
import type { EditorState } from '../../../src/editor/state'
import {
  createSourceRangeForOffsets,
  readEditorMainSource
} from './helpers'

describe('desktop editor document navigation state', () => {
  test('does not invent a placeholder for a non-empty provider miss', () => {
    const source = 'First line.\nLast line.'
    const state = createInitialEditorState(source)

    const anchored = applyDocumentEmptySourcePlaceholderAnchor(state)

    expect(anchored).toBe(state)
    expect(anchored.documentAnchor).toBeNull()
    expect(anchored.selectedSourceRange).toBeNull()
  })

  test('keeps an existing Document selection when a blank-page hit misses the provider', () => {
    const source = 'First line.\nLast line.'
    const state = createInitialEditorState(source)
    const selected = applySelectedSourceRange(
      state,
      createSourceRangeForOffsets(state, 0, 'First'.length)
    )

    expect(applyDocumentEmptySourcePlaceholderAnchor(selected)).toBe(selected)
  })

  test('anchors an otherwise unselected empty document at its first line', () => {
    const state = createInitialEditorState('')

    const anchored = applyDocumentEmptySourcePlaceholderAnchor(state)

    expect(anchored.documentAnchor?.selectedSourceRange.start.offset).toBe(0)
    expect(anchored.selectedSourceRange?.start.offset).toBe(0)
  })

  test('passes collapsed caret direction context when Left reaches a structure boundary', () => {
    const source = '#sym.AA '
    const structureEnd = source.indexOf(' ')
    const state = applySelectedSourceRange(
      createInitialEditorState(source),
      createSourceRangeForOffsets(createInitialEditorState(source), source.length)
    )

    expect(createDocumentCaretMoveTargetRange(state, 'left')).toEqual(
      createSourceRangeForOffsets(state, structureEnd)
    )
    expect(createDocumentTargetMoveContext(state, 'left')).toEqual({
      selectedStartOffset: source.length,
      selectedEndOffset: source.length,
      originStartOffset: source.length,
      originEndOffset: source.length,
      direction: 'left'
    })
  })

  test.each([
    ['left', 0],
    ['up', 0],
    ['right', 6],
    ['down', 6]
  ] as const)(
    'passes the selected pair context when %s collapses to its boundary',
    (direction, originOffset) => {
      const source = '`test`'
      const initial = createInitialEditorState(source)
      const state = applySelectedSourceRange(
        initial,
        createSourceRangeForOffsets(initial, 0, source.length)
      )

      expect(createDocumentTargetMoveContext(state, direction)).toEqual({
        selectedStartOffset: 0,
        selectedEndOffset: source.length,
        originStartOffset: originOffset,
        originEndOffset: originOffset,
        direction
      })
    }
  )

  test('continues past a structure when navigation entered it from the interior', () => {
    const source = 'Before\n\n#theorem[Body]'
    const state = createInitialEditorState(source)
    const structureStart = source.indexOf('#theorem')
    const structureRange = createSourceRangeForOffsets(
      state,
      structureStart,
      source.length
    )
    const interiorRange = createSourceRangeForOffsets(
      state,
      source.indexOf('Body') + 2
    )
    const selected = applyDocumentStructureSelectionRange(
      state,
      structureRange,
      {
        enteredByDirection: 'up',
        originKind: 'text-caret',
        originRange: interiorRange
      }
    )

    expect(createDocumentCaretMoveTargetRange(selected, 'up')).toEqual(
      createSourceRangeForOffsets(state, structureStart - 1)
    )
  })

  test('moves the document caret left and right through English and Chinese source offsets', () => {
    const source = 'Hello 中文 English.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Hello 中文 English.</text></svg>'
      }
    ])
    const englishOffset = source.indexOf('English')
    const chineseEndOffset = source.indexOf(' English')
    const selectedEnglish = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, englishOffset)),
      [{ pageIndex: 0, x: 118, y: 96, height: 16, kind: 'text' }]
    )

    const movedRight = applyDocumentCaretMove(selectedEnglish, 'right')
    const movedLeftFromChineseEnd = applyDocumentCaretMove(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, chineseEndOffset)),
      'left'
    )

    expect(readEditorMainSource(movedRight)).toBe(source)
    expect(movedRight.selectedRenderedPositions).toEqual([])
    expect(movedRight.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(movedRight, englishOffset + 'E'.length)
    )
    expect(movedLeftFromChineseEnd.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(movedLeftFromChineseEnd, chineseEndOffset - '文'.length)
    )
  })

  test.each([
    ['combining mark', 'e\u0301'],
    ['emoji modifier', '👍🏽'],
    ['emoji ZWJ sequence', '👨‍👩‍👧‍👦'],
    ['regional indicator pair', '🇨🇳']
  ])('moves and extends selection across a complete %s grapheme', (_name, grapheme) => {
    const source = `A${grapheme}B`
    const state = createInitialEditorState(source)
    const graphemeStart = 'A'.length
    const graphemeEnd = graphemeStart + grapheme.length
    const selectedBefore = applySelectedSourceRange(
      state,
      createSourceRangeForOffsets(state, graphemeStart)
    )
    const selectedAfter = applySelectedSourceRange(
      state,
      createSourceRangeForOffsets(state, graphemeEnd)
    )

    expect(applyDocumentCaretMove(selectedBefore, 'right').selectedSourceRange).toEqual(
      createSourceRangeForOffsets(state, graphemeEnd)
    )
    expect(applyDocumentCaretMove(selectedAfter, 'left').selectedSourceRange).toEqual(
      createSourceRangeForOffsets(state, graphemeStart)
    )
    expect(applyDocumentSelectionMove(selectedBefore, 'right').selectedSourceRange).toEqual(
      createSourceRangeForOffsets(state, graphemeStart, graphemeEnd)
    )
  })

  test('applies provider document target priority after caret movement chooses a candidate offset', () => {
    const source = 'Alpha\n#rect(width: 40pt, height: 20pt)\n\nBeta\n#pagebreak()\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha</text><rect width="40" height="20"/><text>Beta</text></svg>'
      }
    ])
    const alphaOffset = source.indexOf('Alpha') + 'Al'.length
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, alphaOffset)),
      [{ pageIndex: 0, x: 90, y: 96, height: 16, kind: 'text' }]
    )
    const rectStart = source.indexOf('#rect')
    const rectEnd = source.indexOf('\n\nBeta')
    const emptyLineOffset = source.indexOf('\n\n') + 1
    const pagebreakStart = source.indexOf('#pagebreak')
    const pagebreakEnd = source.length - 1
    const rectCandidate = createSourceRangeForOffsets(rendered, rectStart)
    const rectTargetRange = createSourceRangeForOffsets(rendered, rectStart, rectEnd)
    const emptyCandidate = createSourceRangeForOffsets(rendered, emptyLineOffset)
    const pagebreakCandidate = createSourceRangeForOffsets(rendered, pagebreakStart)
    const pagebreakTargetRange = createSourceRangeForOffsets(
      rendered,
      pagebreakStart,
      pagebreakEnd
    )

    const visibleIntent = createDocumentTargetMoveIntent({
      candidateRange: rectCandidate,
      direction: 'down',
      target: { kind: 'visibleStructure', range: rectTargetRange }
    })
    const invisibleIntent = createDocumentTargetMoveIntent({
      candidateRange: pagebreakCandidate,
      direction: 'down',
      target: { kind: 'invisibleSource', range: pagebreakTargetRange }
    })
    const placeholderIntent = createDocumentTargetMoveIntent({
      candidateRange: emptyCandidate,
      direction: 'down',
      target: {
        kind: 'text',
        range: emptyCandidate,
        placeholderAnchor: true
      }
    })

    const visibleState = applyDocumentTargetMoveIntent(selected, visibleIntent)
    const placeholderState = applyDocumentTargetMoveIntent(selected, placeholderIntent)
    const visibleFromPlaceholderState = placeholderState
      ? applyDocumentTargetMoveIntent(placeholderState, visibleIntent)
      : null

    expect(createDocumentCaretMoveTargetRange(selected, 'down')).toEqual(
      createSourceRangeForOffsets(rendered, source.indexOf('#rect') + alphaOffset)
    )
    expect(visibleIntent.kind).toBe('visible-structure')
    expect(visibleState?.selectedSourceRange).toEqual(rectTargetRange)
    expect(visibleState?.documentStructureSelectionReturnTarget).toEqual({
      enteredByDirection: 'down',
      originKind: 'text-caret',
      originRange: selected.selectedSourceRange
    })
    expect(visibleState?.documentAnchor).toBeNull()
    expect(invisibleIntent.kind).toBe('invisible-source')
    expect(applyDocumentTargetMoveIntent(selected, invisibleIntent)).toMatchObject({
      selectedSourceRange: pagebreakTargetRange,
      documentInvisibleSourceTarget: {
        enteredByDirection: 'down',
        range: pagebreakTargetRange,
        returnRange: pagebreakCandidate
      },
      documentAnchor: null,
      selectedRenderedPositions: [],
      selectedRenderedSelectionBoxes: []
    })
    expect(placeholderIntent.kind).toBe('placeholder-anchor')
    expect(placeholderState?.selectedSourceRange).toEqual(emptyCandidate)
    expect(placeholderState?.documentAnchor?.kind).toBe('document-anchor-preview')
    expect(visibleFromPlaceholderState?.selectedSourceRange).toEqual(rectTargetRange)
    expect(visibleFromPlaceholderState?.documentStructureSelectionReturnTarget).toEqual({
      enteredByDirection: 'down',
      originKind: 'placeholder-anchor',
      originRange: emptyCandidate
    })
  })

  test('uses a preview-only anchor for provider-confirmed empty text slots', () => {
    const state = createInitialEditorState('#rect[]\n')
    const emptyOffset = '#rect['.length
    const emptyRange = createSourceRangeForOffsets(state, emptyOffset)
    const intent = createDocumentTargetMoveIntent({
      candidateRange: emptyRange,
      direction: 'left',
      target: {
        kind: 'text',
        range: emptyRange,
        placeholderAnchor: true
      }
    })
    const next = applyDocumentTargetMoveIntent(state, intent)

    expect(intent.kind).toBe('placeholder-anchor')
    expect(next?.documentAnchor?.selectedSourceRange).toEqual(emptyRange)
    expect(next?.workspace.files[state.workspace.mainFilePath]?.contents).toBe('#rect[]\n')
    expect(createEditorCompileWorkspace(next ?? state).files[
      state.workspace.mainFilePath
    ]?.contents).toBe('#rect[\u00A0]\n')
  })

  test('extends and shrinks a document text selection with Shift+Arrow by source offsets', () => {
    const source = 'Hello world.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Hello world.</text></svg>'
      }
    ])
    const offset = source.indexOf('world')
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, offset)),
      [{ pageIndex: 0, x: 100, y: 96, height: 16, kind: 'text' }]
    )

    const first = applyDocumentSelectionMove(selected, 'right')
    const second = applyDocumentSelectionMove(first, 'right')
    const shrunk = applyDocumentSelectionMove(second, 'left')

    expect(first.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(first, offset, offset + 'w'.length)
    )
    expect(first.selectedRenderedPositions).toEqual([])
    expect(first.selectedRenderedSelectionBoxes).toEqual([])
    expect(second.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(second, offset, offset + 'wo'.length)
    )
    expect(shrunk.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(shrunk, offset, offset + 'w'.length)
    )
  })

  test('moves the document caret by semantic word boundaries', () => {
    const source = 'Hello, 世界 test_name foo-bar。\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Hello, 世界 test_name foo-bar。</text></svg>'
      }
    ])
    const helloEnd = source.indexOf(',')
    const cjkStart = source.indexOf('世界')
    const cjkEnd = cjkStart + '世界'.length
    const snakeStart = source.indexOf('test_name')
    const snakeEnd = snakeStart + 'test_name'.length
    const kebabStart = source.indexOf('foo-bar')
    const kebabEnd = kebabStart + 'foo-bar'.length
    const punctuationEnd = source.indexOf('\n')

    expect(
      applyDocumentCaretMove(
        applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, 0)),
        'right',
        'word'
      ).selectedSourceRange
    ).toEqual(createSourceRangeForOffsets(rendered, helloEnd))
    expect(
      applyDocumentCaretMove(
        applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, cjkStart)),
        'right',
        'word'
      ).selectedSourceRange
    ).toEqual(createSourceRangeForOffsets(rendered, cjkEnd))
    expect(
      applyDocumentCaretMove(
        applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, snakeStart)),
        'right',
        'word'
      ).selectedSourceRange
    ).toEqual(createSourceRangeForOffsets(rendered, snakeEnd))
    expect(
      applyDocumentCaretMove(
        applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, kebabStart)),
        'right',
        'word'
      ).selectedSourceRange
    ).toEqual(createSourceRangeForOffsets(rendered, kebabEnd))
    expect(
      applyDocumentCaretMove(
        applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, punctuationEnd)),
        'left',
        'word'
      ).selectedSourceRange
    ).toEqual(createSourceRangeForOffsets(rendered, kebabEnd))
    expect(
      applyDocumentCaretMove(
        applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, kebabEnd)),
        'left',
        'word'
      ).selectedSourceRange
    ).toEqual(createSourceRangeForOffsets(rendered, kebabStart))
  })

  test('extends document selections by the same semantic word boundaries', () => {
    const source = 'Hello, 世界 test_name foo-bar。\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Hello, 世界 test_name foo-bar。</text></svg>'
      }
    ])
    const snakeStart = source.indexOf('test_name')
    const snakeEnd = snakeStart + 'test_name'.length
    const selectedStart = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, snakeStart)
    )
    const selectedEnd = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, snakeEnd)
    )

    const extendedRight = applyDocumentSelectionMove(selectedStart, 'right', 'word')
    const extendedLeft = applyDocumentSelectionMove(selectedEnd, 'left', 'word')

    expect(extendedRight.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(extendedRight, snakeStart, snakeEnd)
    )
    expect(extendedRight.documentSelectionAnchorOffset).toBe(snakeStart)
    expect(extendedRight.documentSelectionFocusOffset).toBe(snakeEnd)
    expect(extendedRight.selectedRenderedPositions).toEqual([])
    expect(extendedRight.selectedRenderedSelectionBoxes).toEqual([])
    expect(extendedLeft.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(extendedLeft, snakeStart, snakeEnd)
    )
    expect(extendedLeft.documentSelectionAnchorOffset).toBe(snakeEnd)
    expect(extendedLeft.documentSelectionFocusOffset).toBe(snakeStart)
  })

  test('uses source line and document boundaries only as the no-provider fallback', () => {
    const source = 'First line.\nSecond line.\nThird line.'
    const state = createInitialEditorState(source)
    const secondOffset = source.indexOf('Second') + 3
    const selected = applySelectedSourceRange(
      state,
      createSourceRangeForOffsets(state, secondOffset)
    )

    expect(
      createDocumentCaretMoveTargetRange(selected, 'left', 'visualLine')
    ).toEqual(createSourceRangeForOffsets(state, source.indexOf('Second')))
    expect(
      createDocumentCaretMoveTargetRange(selected, 'right', 'visualLine')
    ).toEqual(createSourceRangeForOffsets(state, source.indexOf('\n', secondOffset)))
    expect(
      createDocumentCaretMoveTargetRange(selected, 'up', 'document')
    ).toEqual(createSourceRangeForOffsets(state, 0))
    expect(
      createDocumentCaretMoveTargetRange(selected, 'down', 'document')
    ).toEqual(createSourceRangeForOffsets(state, source.length))
  })

  test('extends and shrinks a document text selection with Shift+Up/Down by source line columns', () => {
    const source = 'First English line.\n中文 second line.\nThird line.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>First English line.</text><text>中文 second line.</text><text>Third line.</text></svg>'
      }
    ])
    const caretOffset = source.indexOf('second') + 'sec'.length
    const previousLineOffset = source.indexOf('English')
    const nextLineOffset = source.indexOf('line.', source.indexOf('Third'))
    const selected = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, caretOffset)
    )

    const extendedUp = applyDocumentSelectionMove(selected, 'up')
    const shrunkDown = applyDocumentSelectionMove(extendedUp, 'down')
    const extendedDown = applyDocumentSelectionMove(selected, 'down')

    expect(extendedUp.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(extendedUp, previousLineOffset, caretOffset)
    )
    expect(extendedUp.documentSelectionAnchorOffset).toBe(caretOffset)
    expect(extendedUp.documentSelectionFocusOffset).toBe(previousLineOffset)
    expect(extendedUp.selectedRenderedPositions).toEqual([])
    expect(extendedUp.selectedRenderedSelectionBoxes).toEqual([])
    expect(shrunkDown.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(shrunkDown, caretOffset)
    )
    expect(shrunkDown.documentSelectionAnchorOffset).toBe(caretOffset)
    expect(shrunkDown.documentSelectionFocusOffset).toBe(caretOffset)
    expect(extendedDown.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(extendedDown, caretOffset, nextLineOffset)
    )
  })

  test('clamps vertical selection to the current line when no adjacent line exists', () => {
    const source = '$x$'
    const state = createInitialEditorState(source)
    const atEnd = applySelectedSourceRange(
      state,
      createSourceRangeForOffsets(state, source.length)
    )
    const atStart = applySelectedSourceRange(
      state,
      createSourceRangeForOffsets(state, 0)
    )

    expect(createDocumentSelectionMoveTargetRange(atEnd, 'up')).toEqual(
      createSourceRangeForOffsets(state, 0)
    )
    expect(createDocumentSelectionMoveTargetRange(atStart, 'down')).toEqual(
      createSourceRangeForOffsets(state, source.length)
    )
  })

  test('moves vertically across CRLF lines without entering the line-break sequence', () => {
    const source = 'Heading\r\n\r\n#lorem(5)\r\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [{
      pageIndex: 0,
      pageSize: { width: 595, height: 842 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Heading</text></svg>'
    }])
    const headingEnd = source.indexOf('\r\n')
    const blankLineStart = headingEnd + 2
    const nextLineStart = source.indexOf('#lorem')
    const selected = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, headingEnd)
    )

    const firstDown = applyDocumentCaretMove(selected, 'down')
    const secondDown = applyDocumentCaretMove(firstDown, 'down')

    expect(firstDown.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(firstDown, blankLineStart)
    )
    expect(secondDown.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(secondDown, nextLineStart)
    )
  })

  test('keeps a pending target move valid when the same compile input finishes rendering', () => {
    const source = 'Heading\n\n#lorem(5)\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [{
      pageIndex: 0,
      pageSize: { width: 595, height: 842 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Heading</text></svg>'
    }])
    const selected = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, source.indexOf('#lorem') - 1)
    )
    const anchored = applyDocumentTargetMoveIntent(selected, {
      kind: 'placeholder-anchor',
      range: selected.selectedSourceRange!
    })!
    const workspace = createDocumentTargetMoveWorkspace(anchored)
    const renderedCurrentState = {
      ...anchored,
      workspace: {
        ...anchored.workspace,
        renderGeneration: anchored.workspace.renderGeneration + 1
      }
    }

    expect(canApplyDocumentTargetMoveResolution(renderedCurrentState, {
      requestKey: createEditorCompileRequestKey(anchored),
      workspace,
      previousRange: anchored.selectedSourceRange
    })).toBe(true)
  })

})
