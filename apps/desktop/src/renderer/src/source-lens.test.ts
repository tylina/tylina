import { describe, expect, test } from 'vitest'

import {
  applyRenderedSvgPages,
  applyDocumentTargetMoveIntent,
  applySelectedRenderedSelectionBoxes,
  applySelectedRenderedPositions,
  applySelectedSourceRange,
  applySourceLensPreviewDraft,
  applyDocumentCaretMove,
  commitSourceLensPreviewDraft,
  createDocumentTargetMoveIntent,
  createEditorCompileWorkspace,
  createInitialEditorState,
  setEditorMode,
  activateDocumentEditingSurface
} from './editor-state'
import type { EditorState } from './editor-state'
import {
  applySourceLensTextInput,
  createSourceLensEnterKeyIntent,
  createCodeTriggerSourceLensDraft,
  createInlineMathTriggerSourceLensDraft,
  createInvisibleSourceTargetSourceLensDraft,
  createLabelAttachTargetSourceLensDraft,
  createLabelTriggerSourceLensDraft,
  createProviderCoarseTargetSourceLensDraft,
  createReferenceTriggerSourceLensDraft,
  createSourceLensDraftReplacement,
  canCommitSourceLensDraftValue,
  hasSuccessfulSourceLensPreviewDraftForValue,
  shouldApplySourceLensExternalValue,
  shouldCancelSourceLensOnBackspace,
  shouldAutoTriggerSourceLensSuggest,
  shouldFinishSourceLensOnBoundaryArrow,
  shouldRequestSourceLensBoundaryFinishAfterArrow,
  shouldPreviewSourceLensDraftBeforeFinish
} from './source-lens'
import type { SourceLensDraft } from './source-lens'

describe('source lens triggers', () => {
  test('auto-triggers Monaco suggestions only for semantic trigger lenses', () => {
    expect(shouldAutoTriggerSourceLensSuggest('code')).toBe(true)
    expect(shouldAutoTriggerSourceLensSuggest('reference')).toBe(true)
    expect(shouldAutoTriggerSourceLensSuggest('inline-math')).toBe(false)
    expect(shouldAutoTriggerSourceLensSuggest('label')).toBe(false)
    expect(shouldAutoTriggerSourceLensSuggest('invisible-source')).toBe(false)
    expect(shouldAutoTriggerSourceLensSuggest('provider-coarse')).toBe(false)
    expect(shouldAutoTriggerSourceLensSuggest(undefined)).toBe(false)
  })

  test('finishes the source lens only when arrow keys leave a collapsed text boundary', () => {
    expect(
      shouldFinishSourceLensOnBoundaryArrow({
        value: 'alpha\nbeta',
        selection: { start: 0, end: 0 },
        key: 'ArrowLeft'
      })
    ).toBe(true)
    expect(
      shouldFinishSourceLensOnBoundaryArrow({
        value: 'alpha\nbeta',
        selection: { start: 3, end: 3 },
        key: 'ArrowLeft'
      })
    ).toBe(false)
    expect(
      shouldFinishSourceLensOnBoundaryArrow({
        value: 'alpha\nbeta',
        selection: { start: 0, end: 2 },
        key: 'ArrowLeft'
      })
    ).toBe(false)
    expect(
      shouldFinishSourceLensOnBoundaryArrow({
        value: 'alpha\nbeta',
        selection: { start: 10, end: 10 },
        key: 'ArrowRight'
      })
    ).toBe(true)
    expect(
      shouldFinishSourceLensOnBoundaryArrow({
        value: 'alpha\nbeta',
        selection: { start: 2, end: 2 },
        key: 'ArrowUp'
      })
    ).toBe(true)
    expect(
      shouldFinishSourceLensOnBoundaryArrow({
        value: 'alpha\nbeta',
        selection: { start: 8, end: 8 },
        key: 'ArrowUp'
      })
    ).toBe(false)
    expect(
      shouldFinishSourceLensOnBoundaryArrow({
        value: 'alpha\nbeta',
        selection: { start: 8, end: 8 },
        key: 'ArrowDown'
      })
    ).toBe(true)
    expect(
      shouldFinishSourceLensOnBoundaryArrow({
        value: '$x$',
        selection: { start: 1, end: 1 },
        key: 'ArrowUp'
      })
    ).toBe(true)
    expect(
      shouldFinishSourceLensOnBoundaryArrow({
        value: '$x$',
        selection: { start: 1, end: 1 },
        key: 'ArrowDown'
      })
    ).toBe(true)
  })

  test('lets Monaco handle source lens arrow editing before requesting a boundary finish', () => {
    expect(
      shouldRequestSourceLensBoundaryFinishAfterArrow({
        value: '$x$',
        beforeSelection: { start: 1, end: 1 },
        afterSelection: { start: 2, end: 2 },
        key: 'ArrowRight',
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        suggestWidgetVisible: false
      })
    ).toBe(false)
    expect(
      shouldRequestSourceLensBoundaryFinishAfterArrow({
        value: '$x$',
        beforeSelection: { start: 3, end: 3 },
        afterSelection: { start: 3, end: 3 },
        key: 'ArrowRight',
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        suggestWidgetVisible: false
      })
    ).toBe(true)
    expect(
      shouldRequestSourceLensBoundaryFinishAfterArrow({
        value: '$x$',
        beforeSelection: { start: 0, end: 3 },
        afterSelection: { start: 3, end: 3 },
        key: 'ArrowRight',
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        suggestWidgetVisible: false
      })
    ).toBe(false)
    expect(
      shouldRequestSourceLensBoundaryFinishAfterArrow({
        value: '$x$',
        beforeSelection: { start: 3, end: 3 },
        afterSelection: { start: 3, end: 3 },
        key: 'ArrowRight',
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: true,
        suggestWidgetVisible: false
      })
    ).toBe(false)
    expect(
      shouldRequestSourceLensBoundaryFinishAfterArrow({
        value: '$x$',
        beforeSelection: { start: 1, end: 1 },
        afterSelection: { start: 1, end: 1 },
        key: 'ArrowUp',
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        suggestWidgetVisible: true
      })
    ).toBe(false)
  })

  test('inserts a newline into the source lens draft at the current selection', () => {
    expect(
      applySourceLensTextInput({
        value: '#set text(size: 12pt)',
        selection: { start: 1, end: 1 },
        text: '\n'
      })
    ).toEqual({
      value: '#\nset text(size: 12pt)',
      selection: { start: 2, end: 2 }
    })

    expect(
      applySourceLensTextInput({
        value: '@old-label',
        selection: { start: 1, end: 'old'.length + 1 },
        text: '\n'
      })
    ).toEqual({
      value: '@\n-label',
      selection: { start: 2, end: 2 }
    })
  })

  test('treats bare Enter as commit and modified Enter as lens-local newline input', () => {
    expect(
      createSourceLensEnterKeyIntent({
        key: 'Enter',
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false
      })
    ).toBe('commit')
    expect(
      createSourceLensEnterKeyIntent({
        key: 'Enter',
        altKey: false,
        ctrlKey: false,
        metaKey: true,
        shiftKey: false
      })
    ).toBe('insert-newline')
    expect(
      createSourceLensEnterKeyIntent({
        key: 'Enter',
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: true
      })
    ).toBe('insert-newline')
    expect(
      createSourceLensEnterKeyIntent({
        key: 'Enter',
        altKey: false,
        ctrlKey: true,
        metaKey: false,
        shiftKey: false
      })
    ).toBeNull()
    expect(
      createSourceLensEnterKeyIntent({
        key: 'a',
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false
      })
    ).toBeNull()
  })

  test('only exits the source lens on Backspace when the lens content is empty', () => {
    expect(
      shouldCancelSourceLensOnBackspace({
        key: 'Backspace',
        value: ''
      })
    ).toBe(true)
    expect(
      shouldCancelSourceLensOnBackspace({
        key: 'Backspace',
        value: '$x$'
      })
    ).toBe(false)
    expect(
      shouldCancelSourceLensOnBackspace({
        key: 'Delete',
        value: ''
      })
    ).toBe(false)
  })

  test('does not commit changed trigger lens drafts before a successful preview exists', () => {
    const draft: SourceLensDraft = {
      range: {
        filePath: '/untitled/main.typ',
        start: { path: '/untitled/main.typ', offset: 0, line: 0, column: 0 },
        end: { path: '/untitled/main.typ', offset: 0, line: 0, column: 0 }
      },
      value: '#',
      originalValue: '',
      anchorBoxes: [{ pageIndex: 0, x: 72, y: 96, width: 2, height: 16 }],
      sourceRevision: 1,
      triggerKind: 'code'
    }
    const unchangedDraft: SourceLensDraft = {
      ...draft,
      value: 'English',
      originalValue: 'English',
      triggerKind: undefined
    }

    expect(
      canCommitSourceLensDraftValue({
        draft,
        hasSuccessfulPreviewDraft: false
      })
    ).toBe(false)
    expect(
      shouldPreviewSourceLensDraftBeforeFinish({
        draft,
        hasPreviewDraft: false
      })
    ).toBe(true)
    expect(
      canCommitSourceLensDraftValue({
        draft,
        hasSuccessfulPreviewDraft: true
      })
    ).toBe(true)
    expect(
      canCommitSourceLensDraftValue({
        draft: unchangedDraft,
        hasSuccessfulPreviewDraft: false
      })
    ).toBe(true)
    expect(
      shouldPreviewSourceLensDraftBeforeFinish({
        draft,
        hasPreviewDraft: true
      })
    ).toBe(false)
  })

  test('opens trigger lenses from placeholder anchors without writing trigger text into source', () => {
    const rendered = applyRenderedSvgPages(createInitialEditorState(''), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
      }
    ])
    const emptyCaret = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, 0)
    )

    expect(createCodeTriggerSourceLensDraft(emptyCaret)).toBeNull()

    const anchored = applyDocumentTargetMoveIntent(emptyCaret, {
      kind: 'placeholder-anchor',
      range: createSourceRangeForOffsets(emptyCaret, 0)
    })
    expect(anchored?.source).toBe('')
    expect(anchored?.pendingSourcePatch?.kind).toBe('document-anchor-preview')
    expect(
      createEditorCompileWorkspace(anchored ?? emptyCaret).files[
        emptyCaret.workspace.mainFilePath
      ]?.contents
    ).toBe('\u00A0')

    const mapped = applySelectedRenderedPositions(anchored ?? emptyCaret, [
      { pageIndex: 0, x: 72, y: 96, height: 16, kind: 'text' }
    ])

    expect(createCodeTriggerSourceLensDraft(mapped)).toEqual({
      range: createSourceRangeForOffsets(mapped, 0),
      value: '#',
      originalValue: '',
      anchorBoxes: [{ pageIndex: 0, x: 72, y: 96, width: 2, height: 16 }],
      sourceRevision: mapped.workspace.sourceRevision,
      initialSelection: { start: 1, end: 1 },
      triggerKind: 'code'
    })
  })

  test('creates an inline math trigger draft from a provider-backed document text caret', () => {
    const source = 'Before after.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Before after.</text></svg>'
      }
    ])
    const offset = source.indexOf('after')
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, offset)),
      [{ pageIndex: 0, x: 118, y: 96, height: 16, kind: 'text' }]
    )

    expect(createInlineMathTriggerSourceLensDraft(selected)).toEqual({
      range: createSourceRangeForOffsets(rendered, offset),
      value: '$$',
      originalValue: '',
      anchorBoxes: [{ pageIndex: 0, x: 118, y: 96, width: 2, height: 16 }],
      sourceRevision: rendered.workspace.sourceRevision,
      initialSelection: { start: 1, end: 1 },
      triggerKind: 'inline-math'
    })
  })

  test('creates a code trigger draft from a provider-backed document text caret', () => {
    const source = 'Before after.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Before after.</text></svg>'
      }
    ])
    const offset = source.indexOf('after')
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, offset)),
      [{ pageIndex: 0, x: 118, y: 96, height: 16, kind: 'text' }]
    )

    expect(createCodeTriggerSourceLensDraft(selected)).toEqual({
      range: createSourceRangeForOffsets(rendered, offset),
      value: '#',
      originalValue: '',
      anchorBoxes: [{ pageIndex: 0, x: 118, y: 96, width: 2, height: 16 }],
      sourceRevision: rendered.workspace.sourceRevision,
      initialSelection: { start: 1, end: 1 },
      triggerKind: 'code'
    })
  })

  test('creates a reference trigger draft from a provider-backed document text caret', () => {
    const source = 'Before after.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Before after.</text></svg>'
      }
    ])
    const offset = source.indexOf('after')
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, offset)),
      [{ pageIndex: 0, x: 118, y: 96, height: 16, kind: 'text' }]
    )

    expect(createReferenceTriggerSourceLensDraft(selected)).toEqual({
      range: createSourceRangeForOffsets(rendered, offset),
      value: '@',
      originalValue: '',
      anchorBoxes: [{ pageIndex: 0, x: 118, y: 96, width: 2, height: 16 }],
      sourceRevision: rendered.workspace.sourceRevision,
      initialSelection: { start: 1, end: 1 },
      triggerKind: 'reference'
    })
  })

  test('creates automatic trigger drafts from the active Split document surface', () => {
    const source = 'Before after.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Before after.</text></svg>'
      }
    ])
    const offset = source.indexOf('after')
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, offset)),
      [{ pageIndex: 0, x: 118, y: 96, height: 16, kind: 'text' }]
    )
    const splitDocument = activateDocumentEditingSurface(setEditorMode(selected, 'split'))

    expect(createCodeTriggerSourceLensDraft(splitDocument)).toMatchObject({
      range: createSourceRangeForOffsets(rendered, offset),
      value: '#',
      triggerKind: 'code'
    })
    expect(createInlineMathTriggerSourceLensDraft(splitDocument)).toMatchObject({
      range: createSourceRangeForOffsets(rendered, offset),
      value: '$$',
      triggerKind: 'inline-math'
    })
    expect(createReferenceTriggerSourceLensDraft(splitDocument)).toMatchObject({
      range: createSourceRangeForOffsets(rendered, offset),
      value: '@',
      triggerKind: 'reference'
    })
  })

  test('keeps automatic trigger drafts out of canonical source and source workspace', () => {
    const source = 'Intro\n\n== 标题\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Intro</text><text>标题</text></svg>'
      }
    ])
    const blankLineOffset = source.indexOf('\n\n') + 1
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, blankLineOffset)),
      [{ pageIndex: 0, x: 72, y: 120, height: 16, kind: 'text' }]
    )
    const triggerDraft = createCodeTriggerSourceLensDraft(selected)
    const previewDraft = triggerDraft
      ? applySourceLensPreviewDraft(selected, {
          range: triggerDraft.range,
          replacement: triggerDraft.value
        })
      : selected
    const compileWorkspace = createEditorCompileWorkspace(previewDraft)

    expect(triggerDraft).not.toBeNull()
    expect(previewDraft.source).toBe(source)
    expect(previewDraft.workspace.files[previewDraft.workspace.mainFilePath]?.contents).toBe(
      source
    )
    expect(compileWorkspace.files[compileWorkspace.mainFilePath]?.contents).toBe(
      'Intro\n#\n== 标题\n'
    )
  })

  test('keeps code trigger lens replacements inline without synthetic newlines', () => {
    const source = '#rect[text]\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>text</text></svg>'
      }
    ])
    const caretOffset = source.indexOf('\n')
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, caretOffset)),
      [{ pageIndex: 0, x: 142, y: 96, height: 16, kind: 'text' }]
    )
    const draft = createCodeTriggerSourceLensDraft(selected)
    const editedDraft = draft && { ...draft, value: '#rect[new]' }
    const previewed = editedDraft
      ? applySourceLensPreviewDraft(selected, {
          range: editedDraft.range,
          replacement: createSourceLensDraftReplacement(editedDraft)
        })
      : selected

    expect(createEditorCompileWorkspace(previewed).files[
      previewed.workspace.mainFilePath
    ]?.contents).toBe('#rect[text]#rect[new]\n')
  })

  test('uses the original anchored range for code trigger replacements after placeholder rendering', () => {
    const source = 'Text\n\n\n== Title\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Text</text><text>Title</text></svg>'
      }
    ])
    const insertionOffset = 'Text\n\n'.length
    const headingStart = source.indexOf('==')
    const insertionRange = createSourceRangeForOffsets(rendered, insertionOffset)
    const visualState = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, headingStart)),
      [{ pageIndex: 0, x: 72, y: 120, height: 16, kind: 'text' }]
    )

    const draft = createCodeTriggerSourceLensDraft(visualState, { range: insertionRange })
    const editedDraft = draft && { ...draft, value: '#let x = 1' }
    const previewed = editedDraft
      ? applySourceLensPreviewDraft(visualState, {
          range: editedDraft.range,
          replacement: createSourceLensDraftReplacement(editedDraft)
        })
      : visualState

    expect(draft?.range.start.offset).toBe(insertionOffset)
    expect(createEditorCompileWorkspace(previewed).files[
      previewed.workspace.mainFilePath
    ]?.contents).toBe('Text\n\n#let x = 1\n== Title\n')
  })

  test('inserts trigger lens draft preview at a collapsed caret without replacing surrounding newlines', () => {
    const source = '= Tylina\n\nText\n\n\n== Title\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Tylina</text><text>Text</text><text>Title</text></svg>'
      }
    ])
    const insertionOffset = source.indexOf('Text') + 'Text\n'.length
    const insertionRange = createSourceRangeForOffsets(rendered, insertionOffset)
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, insertionRange),
      [{ pageIndex: 0, x: 96, y: 120, height: 16, kind: 'text' }]
    )
    const draft = createCodeTriggerSourceLensDraft(selected)
    const editedDraft = draft && { ...draft, value: '#let x = 1' }
    const previewed = editedDraft
      ? applySourceLensPreviewDraft(selected, {
          range: editedDraft.range,
          replacement: createSourceLensDraftReplacement(editedDraft)
        })
      : selected
    const draftSource =
      createEditorCompileWorkspace(previewed).files[previewed.workspace.mainFilePath]?.contents

    expect(insertionRange.start.offset).toBe(insertionRange.end.offset)
    expect(draft?.range).toEqual(insertionRange)
    expect(draftSource).toBe('= Tylina\n\nText\n#let x = 1\n\n== Title\n')
  })

  test('creates code and math trigger lenses from exactly the collapsed caret range', () => {
    const source = '= Tylina\n\nText\n\n\n== Title\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Tylina</text><text>Text</text><text>Title</text></svg>'
      }
    ])
    const caretOffset = source.indexOf('Text') + 'Text\n'.length
    const caretRange = createSourceRangeForOffsets(rendered, caretOffset)
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, caretRange),
      [{ pageIndex: 0, x: 96, y: 120, height: 16, kind: 'text' }]
    )

    const codeDraft = createCodeTriggerSourceLensDraft(selected)
    const mathDraft = createInlineMathTriggerSourceLensDraft(selected)

    expect(caretRange.start.offset).toBe(caretRange.end.offset)
    expect(codeDraft).toMatchObject({
      range: caretRange,
      value: '#',
      originalValue: '',
      initialSelection: { start: 1, end: 1 },
      triggerKind: 'code'
    })
    expect(mathDraft).toMatchObject({
      range: caretRange,
      value: '$$',
      originalValue: '',
      initialSelection: { start: 1, end: 1 },
      triggerKind: 'inline-math'
    })
    expect(createEditorCompileWorkspace(selected).files[
      selected.workspace.mainFilePath
    ]?.contents).toBe(source)
  })

  test('uses the empty-line placeholder anchor as the collapsed code trigger insertion range', () => {
    const source = '= Tylina\n\nText\n\n\n== Title\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Tylina</text><text>Text</text><text>Title</text></svg>'
      }
    ])
    const textEndOffset = source.indexOf('Text') + 'Text'.length
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, textEndOffset)),
      [{ pageIndex: 0, x: 120, y: 120, height: 16, kind: 'text' }]
    )
    const emptyLineAnchor = applySelectedRenderedPositions(
      applyDocumentCaretMove(selected, 'down'),
      [{ pageIndex: 0, x: 96, y: 144, height: 16, kind: 'text' }]
    )
    const draft = createCodeTriggerSourceLensDraft(emptyLineAnchor)
    const editedDraft = draft && { ...draft, value: '#let x = 1' }
    const previewed = editedDraft
      ? applySourceLensPreviewDraft(emptyLineAnchor, {
          range: editedDraft.range,
          replacement: createSourceLensDraftReplacement(editedDraft)
        })
      : emptyLineAnchor

    expect(draft?.range.start.offset).toBe(source.indexOf('\n\n\n==') + '\n\n'.length)
    expect(createEditorCompileWorkspace(previewed).files[
      previewed.workspace.mainFilePath
    ]?.contents).toBe('= Tylina\n\nText\n\n#let x = 1\n== Title\n')
  })

  test('commits a successful code trigger lens preview at the original collapsed insertion range', () => {
    const source = '= Tylina\n\nText\n\n\n== Title\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Tylina</text><text>Text</text><text>Title</text></svg>'
      }
    ])
    const textEndOffset = source.indexOf('Text') + 'Text'.length
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, textEndOffset)),
      [{ pageIndex: 0, x: 120, y: 120, height: 16, kind: 'text' }]
    )
    const emptyLineAnchor = applySelectedRenderedPositions(
      applyDocumentCaretMove(selected, 'down'),
      [{ pageIndex: 0, x: 96, y: 144, height: 16, kind: 'text' }]
    )
    const draft = createCodeTriggerSourceLensDraft(emptyLineAnchor)
    const editedDraft = draft && { ...draft, value: '#let x = 1' }
    const previewed = editedDraft
      ? applySourceLensPreviewDraft(emptyLineAnchor, {
          range: editedDraft.range,
          replacement: createSourceLensDraftReplacement(editedDraft)
        })
      : emptyLineAnchor
    const successfulPreview = applyRenderedSvgPages(previewed, [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Tylina</text><text>Text</text><text>Title</text></svg>'
      }
    ])
    const committed = commitSourceLensPreviewDraft(successfulPreview)

    expect(committed.source).toBe('= Tylina\n\nText\n\n#let x = 1\n== Title\n')
    expect(committed.workspace.files[committed.workspace.mainFilePath]?.contents).toBe(
      committed.source
    )
    expect(committed.pendingSourcePatch).toBeNull()
  })

  test('repeated trigger lens draft previews keep using the original collapsed range', () => {
    const source = '= Tylina\n\nText\n\n\n== Title\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Tylina</text><text>Text</text><text>Title</text></svg>'
      }
    ])
    const insertionOffset = source.indexOf('Text') + 'Text\n'.length
    const range = createSourceRangeForOffsets(rendered, insertionOffset)
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, range),
      [{ pageIndex: 0, x: 96, y: 120, height: 16, kind: 'text' }]
    )
    const draft = createCodeTriggerSourceLensDraft(selected)
    const first = draft
      ? applySourceLensPreviewDraft(selected, {
          range: draft.range,
          replacement: '#let x'
        })
      : selected
    const second = draft
      ? applySourceLensPreviewDraft(first, {
          range: draft.range,
          replacement: '#let x = 1'
        })
      : first

    expect(createEditorCompileWorkspace(second).files[
      second.workspace.mainFilePath
    ]?.contents).toBe('= Tylina\n\nText\n#let x = 1\n\n== Title\n')
  })

  test('does not create a label trigger draft for a plain paragraph text caret', () => {
    const source = 'Before after.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Before after.</text></svg>'
      }
    ])
    const offset = source.indexOf('after')
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, offset)),
      [{ pageIndex: 0, x: 118, y: 96, height: 16, kind: 'text' }]
    )

    expect(createLabelTriggerSourceLensDraft(selected)).toBeNull()
  })

  test('creates a label trigger draft after a provider-backed structure selection', () => {
    const source = '#rect(width: 40pt, height: 20pt)\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><rect width="20" height="20" /></svg>'
      }
    ])
    const start = source.indexOf('#rect')
    const end = source.indexOf('\n')
    const selected = applySelectedRenderedSelectionBoxes(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, start, end)),
      [{ pageIndex: 0, x: 72, y: 120, width: 40, height: 20 }]
    )

    expect(createLabelTriggerSourceLensDraft(selected)).toEqual({
      range: createSourceRangeForOffsets(rendered, end),
      value: ' <_>',
      originalValue: ' <_>',
      anchorBoxes: [{ pageIndex: 0, x: 72, y: 120, width: 40, height: 20 }],
      sourceRevision: rendered.workspace.sourceRevision,
      initialSelection: { start: 2, end: 3 },
      triggerKind: 'label'
    })
  })

  test('creates a label trigger draft from a provider-backed attach target at a text caret', () => {
    const source = '= Heading label target\nAfter.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Heading label target</text><text>After.</text></svg>'
      }
    ])
    const headingStart = source.indexOf('= Heading')
    const headingEnd = source.indexOf('\nAfter.')
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, headingEnd)),
      [{ pageIndex: 0, x: 190, y: 96, height: 22, kind: 'text' }]
    )
    const labelTarget = {
      kind: 'visibleStructure' as const,
      range: createSourceRangeForOffsets(rendered, headingStart, headingEnd)
    }

    expect(createLabelAttachTargetSourceLensDraft(selected, labelTarget)).toEqual({
      range: createSourceRangeForOffsets(rendered, headingEnd),
      value: ' <_>',
      originalValue: ' <_>',
      anchorBoxes: [{ pageIndex: 0, x: 190, y: 96, width: 2, height: 22 }],
      sourceRevision: rendered.workspace.sourceRevision,
      initialSelection: { start: 2, end: 3 },
      triggerKind: 'label'
    })
    expect(createLabelAttachTargetSourceLensDraft(selected, null)).toBeNull()
    expect(
      createLabelAttachTargetSourceLensDraft(selected, {
        kind: 'text',
        range: createSourceRangeForOffsets(rendered, headingEnd)
      })
    ).toBeNull()
    expect(
      createLabelAttachTargetSourceLensDraft(selected, {
        kind: 'providerCoarse',
        range: createSourceRangeForOffsets(rendered, headingStart, headingEnd)
      })
    ).toBeNull()
  })

  test('does not create an inline math trigger draft for structure selections', () => {
    const source = '#rect(width: 40pt, height: 20pt)\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><rect width="20" height="20" /></svg>'
      }
    ])
    const offset = source.indexOf('rect')
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, offset)),
      [{ pageIndex: 0, x: 72, y: 120, height: 20, kind: 'element' }]
    )

    expect(createInlineMathTriggerSourceLensDraft(selected)).toBeNull()
    expect(createCodeTriggerSourceLensDraft(selected)).toBeNull()
    expect(createReferenceTriggerSourceLensDraft(selected)).toBeNull()
  })

  test('creates a source lens draft from a provider-backed invisible source target', () => {
    const source = 'Alpha\n#set text(red)\nBeta\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha</text><text>Beta</text></svg>'
      }
    ])
    const alphaOffset = source.indexOf('Alpha') + 'Alpha'.length
    const setStart = source.indexOf('#set')
    const setEnd = source.indexOf('\nBeta')
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, alphaOffset)),
      [{ pageIndex: 0, x: 118, y: 96, height: 16, kind: 'text' }]
    )
    const invisibleTarget =
      applyDocumentTargetMoveIntent(
        selected,
        createDocumentTargetMoveIntent({
          candidateRange: createSourceRangeForOffsets(rendered, setStart),
          direction: 'down',
          target: {
            kind: 'invisibleSource',
            range: createSourceRangeForOffsets(rendered, setStart, setEnd)
          }
        })
      ) ?? selected

    expect(invisibleTarget.documentInvisibleSourceTarget?.anchorBoxes).toEqual([
      { pageIndex: 0, x: 118, y: 96, width: 2, height: 16 }
    ])
    expect(createInvisibleSourceTargetSourceLensDraft(invisibleTarget)).toEqual({
      range: createSourceRangeForOffsets(rendered, setStart, setEnd),
      value: '#set text(red)',
      originalValue: '#set text(red)',
      anchorBoxes: [{ pageIndex: 0, x: 118, y: 96, width: 2, height: 16 }],
      sourceRevision: rendered.workspace.sourceRevision,
      triggerKind: 'invisible-source'
    })
  })

  test('keeps an invisible source trailing newline as replacement suffix', () => {
    const source = '#let x = 0\n== 标题\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>标题</text></svg>'
      }
    ])
    const letStart = source.indexOf('#let')
    const letEndWithNewline = source.indexOf('==')
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, letStart)),
      [{ pageIndex: 0, x: 72, y: 96, height: 16, kind: 'text' }]
    )
    const invisibleTarget =
      applyDocumentTargetMoveIntent(
        selected,
        createDocumentTargetMoveIntent({
          candidateRange: createSourceRangeForOffsets(rendered, letStart),
          direction: 'down',
          target: {
            kind: 'invisibleSource',
            range: createSourceRangeForOffsets(rendered, letStart, letEndWithNewline)
          }
        })
      ) ?? selected

    const draft = createInvisibleSourceTargetSourceLensDraft(invisibleTarget)
    expect(draft).toMatchObject({
      value: '#let x = 0',
      originalValue: '#let x = 0',
      replacementSuffix: '\n',
      triggerKind: 'invisible-source'
    })

    const editedDraft = draft && { ...draft, value: '#let x = 1' }
    const previewed = editedDraft
      ? applySourceLensPreviewDraft(invisibleTarget, {
          range: editedDraft.range,
          replacement: createSourceLensDraftReplacement(editedDraft)
        })
      : invisibleTarget

    expect(createEditorCompileWorkspace(previewed).files[
      previewed.workspace.mainFilePath
    ]?.contents).toBe('#let x = 1\n== 标题\n')
  })

  test('does not create an invisible source lens draft without rendered positioning', () => {
    const source = 'Alpha\n#set text(red)\nBeta\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha</text><text>Beta</text></svg>'
      }
    ])
    const setStart = source.indexOf('#set')
    const setEnd = source.indexOf('\nBeta')
    const invisibleTarget =
      applyDocumentTargetMoveIntent(
        applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, setStart)),
        createDocumentTargetMoveIntent({
          candidateRange: createSourceRangeForOffsets(rendered, setStart),
          direction: 'down',
          target: {
            kind: 'invisibleSource',
            range: createSourceRangeForOffsets(rendered, setStart, setEnd)
          }
        })
      ) ?? rendered

    expect(invisibleTarget.documentInvisibleSourceTarget?.anchorBoxes).toEqual([])
    expect(createInvisibleSourceTargetSourceLensDraft(invisibleTarget)).toBeNull()
  })

  test('creates a source lens draft from a provider-backed coarse target', () => {
    const source =
      '#show raw.where(block: true): it => rect(width: 100pt, height: 20pt, fill: rgb("#ddeeff"))\n```mermaid\ngraph TD\nA-->B\n```\nAfter.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><rect width="100" height="20"/><text>After.</text></svg>'
      }
    ])
    const rawStart = source.indexOf('```mermaid')
    const rawEnd = source.indexOf('\nAfter.')
    const rawTextOffset = source.indexOf('graph TD')
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, rawTextOffset)),
      [{ pageIndex: 0, x: 64, y: 96, height: 16, kind: 'text' }]
    )
    const coarseTarget =
      applyDocumentTargetMoveIntent(
        selected,
        createDocumentTargetMoveIntent({
          candidateRange: createSourceRangeForOffsets(rendered, rawTextOffset),
          direction: 'down',
          target: {
            kind: 'providerCoarse',
            range: createSourceRangeForOffsets(rendered, rawStart, rawEnd)
          }
        })
      ) ?? selected
    const coarseBoxes = [{ pageIndex: 0, x: 72, y: 120, width: 100, height: 20 }]
    const withBoxes = applySelectedRenderedSelectionBoxes(coarseTarget, coarseBoxes)

    expect(createProviderCoarseTargetSourceLensDraft(withBoxes)).toEqual({
      range: createSourceRangeForOffsets(rendered, rawStart, rawEnd),
      value: '```mermaid\ngraph TD\nA-->B\n```',
      originalValue: '```mermaid\ngraph TD\nA-->B\n```',
      anchorBoxes: coarseBoxes,
      sourceRevision: rendered.workspace.sourceRevision,
      triggerKind: 'provider-coarse'
    })
  })

  test('creates a provider coarse source lens draft before remapped selection boxes arrive', () => {
    const source =
      '#show raw.where(block: true): it => rect(width: 100pt, height: 20pt, fill: rgb("#ddeeff"))\n```mermaid\ngraph TD\nA-->B\n```\nAfter.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><rect width="100" height="20"/><text>After.</text></svg>'
      }
    ])
    const rawStart = source.indexOf('```mermaid')
    const rawEnd = source.indexOf('\nAfter.')
    const rawTextOffset = source.indexOf('graph TD')
    const anchorBox = { pageIndex: 0, x: 64, y: 96, width: 2, height: 16 }
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, rawTextOffset)),
      [
        {
          pageIndex: anchorBox.pageIndex,
          x: anchorBox.x,
          y: anchorBox.y,
          height: anchorBox.height,
          kind: 'text'
        }
      ]
    )
    const coarseTarget =
      applyDocumentTargetMoveIntent(
        selected,
        createDocumentTargetMoveIntent({
          candidateRange: createSourceRangeForOffsets(rendered, rawTextOffset),
          direction: 'down',
          target: {
            kind: 'providerCoarse',
            range: createSourceRangeForOffsets(rendered, rawStart, rawEnd)
          }
        })
      ) ?? selected

    expect(coarseTarget.selectedRenderedSelectionBoxes).toEqual([])
    expect(createProviderCoarseTargetSourceLensDraft(coarseTarget)).toEqual({
      range: createSourceRangeForOffsets(rendered, rawStart, rawEnd),
      value: '```mermaid\ngraph TD\nA-->B\n```',
      originalValue: '```mermaid\ngraph TD\nA-->B\n```',
      anchorBoxes: [anchorBox],
      sourceRevision: rendered.workspace.sourceRevision,
      triggerKind: 'provider-coarse'
    })
  })

  test('clears stale invisible source feedback after committing its source lens draft', () => {
    const source = 'Alpha\n#set text(red)\nBeta\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha</text><text>Beta</text></svg>'
      }
    ])
    const alphaOffset = source.indexOf('Alpha') + 'Alpha'.length
    const setStart = source.indexOf('#set')
    const setEnd = source.indexOf('\nBeta')
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, alphaOffset)),
      [{ pageIndex: 0, x: 118, y: 96, height: 16, kind: 'text' }]
    )
    const invisibleTarget =
      applyDocumentTargetMoveIntent(
        selected,
        createDocumentTargetMoveIntent({
          candidateRange: createSourceRangeForOffsets(rendered, setStart),
          direction: 'down',
          target: {
            kind: 'invisibleSource',
            range: createSourceRangeForOffsets(rendered, setStart, setEnd)
          }
        })
      ) ?? selected
    const draft = createInvisibleSourceTargetSourceLensDraft(invisibleTarget)

    expect(draft).not.toBeNull()

    const previewed = applyRenderedSvgPages(
      applySourceLensPreviewDraft(invisibleTarget, {
        range: draft?.range ?? createSourceRangeForOffsets(rendered, setStart, setEnd),
        replacement: '#set text(blue)'
      }),
      [
        {
          pageIndex: 0,
          pageSize: { width: 595, height: 842 },
          svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha</text><text>Beta</text></svg>'
        }
      ]
    )
    const committed = commitSourceLensPreviewDraft(previewed)

    expect(committed.source).toBe('Alpha\n#set text(blue)\nBeta\n')
    expect(committed.documentInvisibleSourceTarget).toBeNull()
    expect(committed.selectedRenderedPositions).toEqual([])
    expect(committed.selectedRenderedSelectionBoxes).toEqual([])
  })

  test('keeps a successful source lens preview committable when the same draft is applied again', () => {
    const source = 'Alpha $x$ Beta'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha x Beta</text></svg>'
      }
    ])
    const mathStart = source.indexOf('$x$')
    const mathEnd = mathStart + '$x$'.length
    const range = createSourceRangeForOffsets(rendered, mathStart, mathEnd)
    const previewed = applySourceLensPreviewDraft(rendered, {
      range,
      replacement: '$y$'
    })
    const successfulPreview = applyRenderedSvgPages(previewed, [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha y Beta</text></svg>'
      }
    ])

    const appliedAgain = applySourceLensPreviewDraft(successfulPreview, {
      range,
      replacement: '$y$'
    })
    const committed = commitSourceLensPreviewDraft(appliedAgain)

    expect(appliedAgain.compileStatus).toBe('success')
    expect(committed.source).toBe('Alpha $y$ Beta')
    expect(committed.pendingSourcePatch).toBeNull()
  })

  test('does not treat a stale successful preview as committable for a newer lens value', () => {
    const source = 'Alpha $x$ Beta'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha x Beta</text></svg>'
      }
    ])
    const mathStart = source.indexOf('$x$')
    const mathEnd = mathStart + '$x$'.length
    const range = createSourceRangeForOffsets(rendered, mathStart, mathEnd)
    const draft: SourceLensDraft = {
      range,
      value: '$xy$',
      originalValue: '$x$',
      anchorBoxes: [{ pageIndex: 0, x: 120, y: 96, width: 12, height: 16 }],
      sourceRevision: rendered.workspace.sourceRevision,
      triggerKind: 'inline-math'
    }
    const successfulPreview = applyRenderedSvgPages(
      applySourceLensPreviewDraft(rendered, {
        range,
        replacement: draft.value
      }),
      [
        {
          pageIndex: 0,
          pageSize: { width: 595, height: 842 },
          svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha xy Beta</text></svg>'
        }
      ]
    )
    const newerDraft = {
      ...draft,
      value: '$x$'
    }

    expect(
      hasSuccessfulSourceLensPreviewDraftForValue({
        state: successfulPreview,
        draft
      })
    ).toBe(true)
    expect(
      hasSuccessfulSourceLensPreviewDraftForValue({
        state: successfulPreview,
        draft: newerDraft
      })
    ).toBe(false)
  })

  test('does not apply stale external lens values over the latest local Monaco edit', () => {
    expect(
      shouldApplySourceLensExternalValue({
        modelValue: '$x$',
        externalValue: '$xy$',
        lastLocalValue: '$x$'
      })
    ).toBe(false)

    expect(
      shouldApplySourceLensExternalValue({
        modelValue: '$x$',
        externalValue: '$x$',
        lastLocalValue: '$x$'
      })
    ).toBe(false)

    expect(
      shouldApplySourceLensExternalValue({
        modelValue: '$x$',
        externalValue: '$z$',
        lastLocalValue: null
      })
    ).toBe(true)
  })

})

function createSourceRangeForOffsets(
  state: EditorState,
  startOffset: number,
  endOffset = startOffset
): NonNullable<EditorState['selectedSourceRange']> {
  return {
    filePath: state.workspace.mainFilePath,
    start: createSourcePositionForOffset(state, startOffset),
    end: createSourcePositionForOffset(state, endOffset)
  }
}

function createSourcePositionForOffset(
  state: EditorState,
  offset: number
): NonNullable<EditorState['selectedSourceRange']>['start'] {
  const sourceBeforeOffset = state.source.slice(0, offset)
  const lines = sourceBeforeOffset.split('\n')

  return {
    path: state.workspace.mainFilePath,
    offset,
    line: lines.length - 1,
    column: lines.at(-1)?.length ?? 0
  }
}
