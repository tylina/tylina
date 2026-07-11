import { describe, expect, test } from 'vitest'

import {
  activateDocumentEditingSurface,
  applyAtomicSourceEdit,
  applyDocumentTargetMoveIntent,
  applyRenderedSvgPages,
  applySelectedRenderedPositions,
  applySelectedSourceRange,
  applySourceLensPreviewDraft,
  commitSourceLensPreviewDraft,
  createEditorCompileWorkspace,
  createInitialEditorState,
  setEditorMode
} from '../../../../src/renderer/src/editor/state'
import type { SourceLensDraft } from '../../../../src/renderer/src/source-lens/model'
import {
  canCommitSourceLensDraftValue,
  createCodeTriggerSourceLensDraft,
  createInlineMathTriggerSourceLensDraft,
  createReferenceTriggerSourceLensDraft,
  createSourceLensDraftReplacement,
  shouldPreviewSourceLensDraftBeforeFinish
} from '../../../../src/renderer/src/source-lens/model'

import { createSourceRangeForOffsets } from './helpers'

describe('source lens trigger drafts', () => {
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

  test('opens an inline math lens at the caret after an atomic symbol source edit', () => {
    const source = 'Text\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Text</text></svg>'
      }
    ])
    const insertionOffset = source.indexOf('\n')
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(
        rendered,
        createSourceRangeForOffsets(rendered, insertionOffset)
      ),
      [{ pageIndex: 0, x: 118, y: 96, height: 16, kind: 'text' }]
    )
    const withSymbol = applyAtomicSourceEdit(selected, {
      filePath: selected.workspace.mainFilePath,
      startOffset: insertionOffset,
      endOffset: insertionOffset,
      replacement: '#sym.Alpha '
    })

    expect(withSymbol.source).toBe('Text#sym.Alpha \n')
    expect(withSymbol.workspace.files[withSymbol.workspace.mainFilePath]?.contents).toBe(
      withSymbol.source
    )
    expect(withSymbol.pendingSourcePatch).toBeNull()

    const mapped = applySelectedRenderedPositions(
      applyRenderedSvgPages(withSymbol, [
        {
          pageIndex: 0,
          pageSize: { width: 595, height: 842 },
          svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>TextΑ</text></svg>'
        }
      ]),
      [{ pageIndex: 0, x: 146, y: 96, height: 16, kind: 'text' }]
    )
    const lensDraft = createInlineMathTriggerSourceLensDraft(mapped)
    const previewed = lensDraft
      ? applySourceLensPreviewDraft(mapped, {
          range: lensDraft.range,
          replacement: '$x$'
        })
      : mapped

    expect(lensDraft?.range.start.offset).toBe(insertionOffset + '#sym.Alpha '.length)
    expect(createEditorCompileWorkspace(previewed).files[
      previewed.workspace.mainFilePath
    ]?.contents).toBe('Text#sym.Alpha $x$\n')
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

    const successfulPreview = applyRenderedSvgPages(previewed, [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Text</text><text>Title</text></svg>'
      }
    ])
    const committed = commitSourceLensPreviewDraft(successfulPreview)

    expect(committed.source).toBe('Text\n\n#let x = 1\n== Title\n')
    expect(committed.pendingSourcePatch).toBeNull()
    expect(committed.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(committed, insertionOffset + '#let x = 1'.length)
    )
  })
})
