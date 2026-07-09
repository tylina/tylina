import { describe, expect, test, vi } from 'vitest'

import {
  TYLINA_RENDERED_EVENT,
  applyDocumentBackspace,
  applyDocumentCompositionCancel,
  applyDocumentCompositionCommit,
  applyDocumentCompositionPreview,
  applyDocumentCut,
  applyDocumentDelete,
  applyDocumentDragSelection,
  applyDocumentDoubleClickSelection,
  applyDocumentInsertLineBelow,
  applyDocumentProviderMissPlaceholderAnchor,
  applyDocumentShiftClickSelection,
  applyDocumentCaretMove,
  applyDocumentStructureSelectionRange,
  applyDocumentTargetMoveIntent,
  applyDocumentSelectionMove,
  applyIncrementalSvgRenderResult,
  applyDocumentPaste,
  applyDocumentTextInput,
  activateDocumentEditingSurface,
  activateSourceEditingSurface,
  applySourceEditorSelection,
  applyRenderedSvgPages,
  applySelectedRenderedPositions,
  applySelectedRenderedSelectionBoxes,
  applySelectedSourceRange,
  applySourceLensPreviewDraft,
  cancelSourceLensPreviewDraft,
  applyEditorHistoryRedo,
  applyEditorHistoryUndo,
  canApplyResolvedDocumentDragSelection,
  canResolveSelectedRenderedCaret,
  canResolveSelectedRenderedSelection,
  commitSourceLensPreviewDraft,
  createCompileErrorSummary,
  createEditorCompileRequestKey,
  createEditorCompileWorkspace,
  createDocumentCaretMoveTargetRange,
  createDocumentTargetMoveContext,
  createDocumentTargetMoveIntent,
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
  shouldOpenDocumentSelectionLensOnEnter,
  shouldRenderDocumentSourceSelectionRange,
  switchEditorWorkspaceMainFile,
  updateEditorSource,
  updateEditorSourceFile
} from '../../../../src/renderer/src/editor/state'
import type { EditorState } from '../../../../src/renderer/src/editor/state'
import {
  createSourceRangeForOffsets,
  createSourceRangeForFileOffsets,
  withWorkspaceFile
} from './helpers'

describe('desktop editor source lens rendering state', () => {
  test('source lens preview draft replaces mixed Chinese and English source without committing history', () => {
    const source = '中文段落 English mixed words.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>中文段落 English mixed words.</text></svg>'
      }
    ])
    const start = source.indexOf('English')
    const end = start + 'English'.length
    const range = createSourceRangeForOffsets(rendered, start, end)
    const selected = applySelectedRenderedSelectionBoxes(applySelectedSourceRange(rendered, range), [
      { pageIndex: 0, x: 104, y: 120, width: 56, height: 16 }
    ])

    const draft = applySourceLensPreviewDraft(selected, {
      range,
      replacement: 'English edited 中文'
    })
    const nextSource = '中文段落 English edited 中文 mixed words.\n'
    const compileWorkspace = createEditorCompileWorkspace(draft)

    expect(draft.source).toBe(source)
    expect(draft.workspace.files[draft.workspace.mainFilePath]?.contents).toBe(source)
    expect(draft.workspace.sourceRevision).toBe(rendered.workspace.sourceRevision)
    expect(draft.history.undoStack).toHaveLength(0)
    expect(draft.pendingSourcePatch).toMatchObject({
      kind: 'source-lens-preview',
      originalSource: source,
      selectedSourceRange: createSourceRangeForOffsets(
        draft,
        start + 'English edited 中文'.length
      )
    })
    expect(draft.selectedSourceRange).toEqual(range)
    expect(draft.selectedRenderedSelectionBoxes).toEqual(selected.selectedRenderedSelectionBoxes)
    expect(compileWorkspace.sourceRevision).toBe(rendered.workspace.sourceRevision + 1)
    expect(compileWorkspace.files[compileWorkspace.mainFilePath]?.contents).toBe(nextSource)
  })

  test('source lens preview draft can edit an imported workspace file without rewriting the main source', () => {
    const mainSource = '#import "dep.typ": dep_text\n#dep_text\n'
    const depFilePath = '/untitled/dep.typ'
    const depSource = '#let dep_text = [Imported 中文 English]\n'
    const rendered = applyRenderedSvgPages(
      withWorkspaceFile(createInitialEditorState(mainSource), depFilePath, depSource),
      [
        {
          pageIndex: 0,
          pageSize: { width: 595, height: 842 },
          svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Imported 中文 English</text></svg>'
        }
      ]
    )
    const start = depSource.indexOf('English')
    const end = start + 'English'.length
    const range = createSourceRangeForFileOffsets(depSource, depFilePath, start, end)
    const selected = applySelectedRenderedSelectionBoxes(applySelectedSourceRange(rendered, range), [
      { pageIndex: 0, x: 104, y: 120, width: 56, height: 16 }
    ])

    const draft = applySourceLensPreviewDraft(selected, {
      range,
      replacement: 'English edited 中文'
    })
    const nextDepSource = '#let dep_text = [Imported 中文 English edited 中文]\n'
    const compileWorkspace = createEditorCompileWorkspace(draft)

    expect(draft.source).toBe(mainSource)
    expect(draft.workspace.files[draft.workspace.mainFilePath]?.contents).toBe(mainSource)
    expect(draft.workspace.files[depFilePath]?.contents).toBe(depSource)
    expect(draft.workspace.sourceRevision).toBe(rendered.workspace.sourceRevision)
    expect(draft.history.undoStack).toHaveLength(0)
    expect(draft.pendingSourcePatch).toMatchObject({
      kind: 'source-lens-preview',
      filePath: depFilePath,
      originalSource: depSource,
      draftSource: nextDepSource,
      selectedSourceRange: createSourceRangeForFileOffsets(
        nextDepSource,
        depFilePath,
        start + 'English edited 中文'.length
      )
    })
    expect(compileWorkspace.sourceRevision).toBe(rendered.workspace.sourceRevision + 1)
    expect(compileWorkspace.files[compileWorkspace.mainFilePath]?.contents).toBe(mainSource)
    expect(compileWorkspace.files[depFilePath]?.contents).toBe(nextDepSource)

    const previewed = applyRenderedSvgPages(draft, [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Imported 中文 English edited 中文</text></svg>'
      }
    ])
    const committed = commitSourceLensPreviewDraft(previewed)

    expect(committed.source).toBe(mainSource)
    expect(committed.workspace.files[committed.workspace.mainFilePath]?.contents).toBe(mainSource)
    expect(committed.workspace.files[depFilePath]?.contents).toBe(nextDepSource)
    expect(committed.workspace.sourceRevision).toBe(rendered.workspace.sourceRevision + 1)
    expect(committed.history.undoStack[0]).toMatchObject({
      kind: 'source-patch',
      patch: {
        path: depFilePath,
        before: depSource,
        after: nextDepSource
      }
    })

    const undone = applyEditorHistoryUndo(committed)
    expect(undone.source).toBe(mainSource)
    expect(undone.workspace.files[undone.workspace.mainFilePath]?.contents).toBe(mainSource)
    expect(undone.workspace.files[depFilePath]?.contents).toBe(depSource)
    expect(undone.workspace.sourceRevision).toBe(committed.workspace.sourceRevision + 1)
  })

  test('source lens preview starts a fresh patch when the replacement range changes', () => {
    const source = 'Alpha Beta Gamma\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha Beta Gamma</text></svg>'
      }
    ])
    const alphaRange = createSourceRangeForOffsets(
      rendered,
      source.indexOf('Alpha'),
      source.indexOf('Alpha') + 'Alpha'.length
    )
    const gammaRange = createSourceRangeForOffsets(
      rendered,
      source.indexOf('Gamma'),
      source.indexOf('Gamma') + 'Gamma'.length
    )
    const alphaSelected = applySelectedRenderedSelectionBoxes(
      applySelectedSourceRange(rendered, alphaRange),
      [{ pageIndex: 0, x: 72, y: 96, width: 38, height: 16 }]
    )
    const alphaDraft = applySourceLensPreviewDraft(alphaSelected, {
      range: alphaRange,
      replacement: 'First'
    })
    const gammaSelected = applySelectedRenderedSelectionBoxes(
      applySelectedSourceRange(alphaDraft, gammaRange),
      [{ pageIndex: 0, x: 156, y: 96, width: 48, height: 16 }]
    )

    const gammaDraft = applySourceLensPreviewDraft(gammaSelected, {
      range: gammaRange,
      replacement: 'Last'
    })

    expect(gammaDraft.pendingSourcePatch).toMatchObject({
      kind: 'source-lens-preview',
      sourceRange: gammaRange,
      originalSelectedRenderedSelectionBoxes: [
        { pageIndex: 0, x: 156, y: 96, width: 48, height: 16 }
      ]
    })
    expect(createEditorCompileWorkspace(gammaDraft).files[
      gammaDraft.workspace.mainFilePath
    ]?.contents).toBe('Alpha Beta Last\n')
  })

  test('source lens previews are compile snapshots, not delayed input state', () => {
    const source = '中文段落 English mixed words.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>中文段落 English mixed words.</text></svg>'
      }
    ])
    const start = source.indexOf('English')
    const end = start + 'English'.length
    const selected = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, start, end)
    )
    const documentDraft = applyDocumentTextInput(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, start)),
      'typed '
    )
    const sourceLensDraft = applySourceLensPreviewDraft(selected, {
      range: createSourceRangeForOffsets(rendered, start, end),
      replacement: 'English edited 中文'
    })

    expect(documentDraft.source).toBe('中文段落 typed English mixed words.\n')
    expect(createEditorCompileWorkspace(documentDraft).files[
      documentDraft.workspace.mainFilePath
    ]?.contents).toBe('中文段落 typed English mixed words.\n')
    expect(sourceLensDraft.source).toBe(source)
    expect(createEditorCompileWorkspace(sourceLensDraft).files[
      sourceLensDraft.workspace.mainFilePath
    ]?.contents).toBe('中文段落 English edited 中文 mixed words.\n')
    expect(createEditorCompileRequestKey(sourceLensDraft)).toContain('English edited 中文')
  })

  test('source lens successful preview updates SVG without committing the undo transaction', () => {
    const source = '中文段落 English mixed words.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>中文段落 English mixed words.</text></svg>'
      }
    ])
    const start = source.indexOf('English')
    const end = start + 'English'.length
    const range = createSourceRangeForOffsets(rendered, start, end)
    const selected = applySelectedRenderedSelectionBoxes(applySelectedSourceRange(rendered, range), [
      { pageIndex: 0, x: 104, y: 120, width: 56, height: 16 }
    ])
    const draft = applySourceLensPreviewDraft(selected, {
      range,
      replacement: 'English edited 中文'
    })

    expect(draft.compileStatus).toBe('compiling')

    const previewed = applyRenderedSvgPages(draft, [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>中文段落 English edited 中文 mixed words.</text></svg>'
      }
    ])

    expect(previewed.source).toBe(source)
    expect(previewed.preview.svgPages[0]?.svg).toContain('English edited 中文')
    expect(previewed.workspace.files[previewed.workspace.mainFilePath]?.contents).toBe(source)
    expect(previewed.workspace.sourceRevision).toBe(rendered.workspace.sourceRevision)
    expect(previewed.preview.snapshot.sourceRevision).toBe(rendered.workspace.sourceRevision + 1)
    expect(previewed.pendingSourcePatch).toMatchObject({ kind: 'source-lens-preview' })
    expect(previewed.history.undoStack).toHaveLength(0)
    expect(previewed.selectedRenderedSelectionBoxes).toEqual(selected.selectedRenderedSelectionBoxes)
  })

  test('source lens preview and commit edit a package label with mixed Chinese and English text', () => {
    const source = `#import "@preview/cetz:0.4.2": canvas
#import "@preview/cetz-plot:0.1.3": plot
#set page(width: 280pt, height: 200pt, margin: 14pt)
#canvas({
  plot.plot(
    x-label: [中文 X English axis],
    legend: "north-west",
    {
      plot.add(
        ((0, 0), (1, 1)),
        label: [中文 Plot English curve],
      )
    },
  )
})
`
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 280, height: 200 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>中文 Plot English curve</text></svg>'
      }
    ])
    const labelStart = source.indexOf('中文 Plot English curve')
    const labelEnd = labelStart + '中文 Plot English curve'.length
    const range = createSourceRangeForOffsets(rendered, labelStart, labelEnd)
    const selected = applySelectedRenderedSelectionBoxes(applySelectedSourceRange(rendered, range), [
      { pageIndex: 0, x: 40, y: 48, width: 148, height: 18 }
    ])

    const draft = applySourceLensPreviewDraft(selected, {
      range,
      replacement: '中文 Plot Edited English curve'
    })
    const draftCompileWorkspace = createEditorCompileWorkspace(draft)
    const previewed = applyRenderedSvgPages(draft, [
      {
        pageIndex: 0,
        pageSize: { width: 280, height: 200 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>中文 Plot Edited English curve</text></svg>'
      }
    ])
    const committed = commitSourceLensPreviewDraft(previewed)

    expect(draft.source).toBe(source)
    expect(draft.workspace.files[draft.workspace.mainFilePath]?.contents).toBe(source)
    expect(draftCompileWorkspace.files[draftCompileWorkspace.mainFilePath]?.contents).toContain(
      '中文 Plot Edited English curve'
    )
    expect(draft.workspace.sourceRevision).toBe(rendered.workspace.sourceRevision)
    expect(previewed.preview.snapshot.sourceRevision).toBe(rendered.workspace.sourceRevision + 1)
    expect(previewed.history.undoStack).toHaveLength(0)
    expect(committed.source).toContain('中文 Plot Edited English curve')
    expect(committed.source).not.toContain('中文 Plot English curve')
    expect(committed.workspace.files[committed.workspace.mainFilePath]?.contents).toBe(
      committed.source
    )
    expect(committed.workspace.sourceRevision).toBe(rendered.workspace.sourceRevision + 1)
    expect(committed.history.undoStack[0]).toMatchObject({
      kind: 'source-patch',
      patch: {
        before: source,
        after: committed.source
      }
    })
  })

  test('source lens preview and commit edit a Lilaq package label with mixed Chinese and English text', () => {
    const source = `#import "@preview/lilaq:0.6.0" as lq
#set page(width: 300pt, height: 220pt, margin: 14pt)
#lq.diagram(
  width: 7cm,
  height: 4.2cm,
  title: [中文 Lilaq English Chart],
  xlabel: [English X 中文 axis],
  ylabel: [中文 Y English axis],
  legend: (position: top),
  xlim: (0, 3),
  ylim: (0, 9),
  lq.plot(
    (0, 1, 2, 3),
    (0, 1, 4, 9),
    mark: "o",
    color: blue,
    label: [中文 Lilaq English series],
  ),
)
`
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 300, height: 220 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>中文 Lilaq English series</text></svg>'
      }
    ])
    const labelStart = source.indexOf('中文 Lilaq English series')
    const labelEnd = labelStart + '中文 Lilaq English series'.length
    const range = createSourceRangeForOffsets(rendered, labelStart, labelEnd)
    const selected = applySelectedRenderedSelectionBoxes(applySelectedSourceRange(rendered, range), [
      { pageIndex: 0, x: 82, y: 56, width: 156, height: 18 }
    ])

    const draft = applySourceLensPreviewDraft(selected, {
      range,
      replacement: '中文 Lilaq Edited English series'
    })
    const draftCompileWorkspace = createEditorCompileWorkspace(draft)
    const previewed = applyRenderedSvgPages(draft, [
      {
        pageIndex: 0,
        pageSize: { width: 300, height: 220 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>中文 Lilaq Edited English series</text></svg>'
      }
    ])
    const committed = commitSourceLensPreviewDraft(previewed)

    expect(draft.source).toBe(source)
    expect(draft.workspace.files[draft.workspace.mainFilePath]?.contents).toBe(source)
    expect(draftCompileWorkspace.files[draftCompileWorkspace.mainFilePath]?.contents).toContain(
      '中文 Lilaq Edited English series'
    )
    expect(draft.workspace.sourceRevision).toBe(rendered.workspace.sourceRevision)
    expect(previewed.preview.snapshot.sourceRevision).toBe(rendered.workspace.sourceRevision + 1)
    expect(previewed.history.undoStack).toHaveLength(0)
    expect(committed.source).toContain('中文 Lilaq Edited English series')
    expect(committed.source).not.toContain('中文 Lilaq English series')
    expect(committed.workspace.files[committed.workspace.mainFilePath]?.contents).toBe(
      committed.source
    )
    expect(committed.history.undoStack[0]).toMatchObject({
      kind: 'source-patch',
      patch: {
        before: source,
        after: committed.source
      }
    })
  })

  test('source lens preview and commit edit a Theorion theorem body with mixed Chinese and English text', () => {
    const source = `#import "@preview/theorion:0.4.0": *
#show: show-theorion
#set page(width: 280pt, height: 180pt, margin: 16pt)
#theorem(title: "中文 English theorem title")[
  中文 theorem body with English text.
]
After theorem.
`
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 280, height: 180 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>中文 theorem body with English text.</text></svg>'
      }
    ])
    const bodyStart = source.indexOf('中文 theorem body')
    const bodyEnd = bodyStart + '中文 theorem body with English text.'.length
    const range = createSourceRangeForOffsets(rendered, bodyStart, bodyEnd)
    const selected = applySelectedRenderedSelectionBoxes(applySelectedSourceRange(rendered, range), [
      { pageIndex: 0, x: 20, y: 68, width: 218, height: 18 }
    ])

    const draft = applySourceLensPreviewDraft(selected, {
      range,
      replacement: '中文 theorem body with Edited English text.'
    })
    const draftCompileWorkspace = createEditorCompileWorkspace(draft)
    const previewed = applyRenderedSvgPages(draft, [
      {
        pageIndex: 0,
        pageSize: { width: 280, height: 180 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>中文 theorem body with Edited English text.</text></svg>'
      }
    ])
    const committed = commitSourceLensPreviewDraft(previewed)

    expect(draft.source).toBe(source)
    expect(draft.workspace.files[draft.workspace.mainFilePath]?.contents).toBe(source)
    expect(draftCompileWorkspace.files[draftCompileWorkspace.mainFilePath]?.contents).toContain(
      '中文 theorem body with Edited English text.'
    )
    expect(draft.workspace.sourceRevision).toBe(rendered.workspace.sourceRevision)
    expect(previewed.preview.snapshot.sourceRevision).toBe(rendered.workspace.sourceRevision + 1)
    expect(previewed.history.undoStack).toHaveLength(0)
    expect(committed.source).toContain('中文 theorem body with Edited English text.')
    expect(committed.source).not.toContain('中文 theorem body with English text.')
    expect(committed.workspace.files[committed.workspace.mainFilePath]?.contents).toBe(
      committed.source
    )
    expect(committed.history.undoStack[0]).toMatchObject({
      kind: 'source-patch',
      patch: {
        before: source,
        after: committed.source
      }
    })
  })

  test('source lens preview and commit edit a Touying slide body with mixed Chinese and English text', () => {
    const source = `#import "@preview/touying:0.7.3": *
#import themes.simple: *
#show: simple-theme.with(
  aspect-ratio: "16-9",
  config-page(width: 320pt, height: 180pt),
)
#set text(size: 12pt)
= 中文 Touying English Deck
== 中文 First English Slide
中文 Touying English first slide body.
== Second Slide
Second Touying English slide body.
`
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 320, height: 180 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>中文 Touying English first slide body.</text></svg>'
      },
      {
        pageIndex: 1,
        pageSize: { width: 320, height: 180 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Second Touying English slide body.</text></svg>'
      }
    ])
    const bodyStart = source.indexOf('中文 Touying English first slide body.')
    const bodyEnd = bodyStart + '中文 Touying English first slide body.'.length
    const range = createSourceRangeForOffsets(rendered, bodyStart, bodyEnd)
    const selected = applySelectedRenderedSelectionBoxes(applySelectedSourceRange(rendered, range), [
      { pageIndex: 0, x: 24, y: 84, width: 226, height: 18 }
    ])

    const draft = applySourceLensPreviewDraft(selected, {
      range,
      replacement: '中文 Touying Edited English first slide body.'
    })
    const draftCompileWorkspace = createEditorCompileWorkspace(draft)
    const previewed = applyRenderedSvgPages(draft, [
      {
        pageIndex: 0,
        pageSize: { width: 320, height: 180 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>中文 Touying Edited English first slide body.</text></svg>'
      },
      {
        pageIndex: 1,
        pageSize: { width: 320, height: 180 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Second Touying English slide body.</text></svg>'
      }
    ])
    const committed = commitSourceLensPreviewDraft(previewed)

    expect(draft.source).toBe(source)
    expect(draft.workspace.files[draft.workspace.mainFilePath]?.contents).toBe(source)
    expect(draftCompileWorkspace.files[draftCompileWorkspace.mainFilePath]?.contents).toContain(
      '中文 Touying Edited English first slide body.'
    )
    expect(draft.workspace.sourceRevision).toBe(rendered.workspace.sourceRevision)
    expect(previewed.preview.svgPages).toHaveLength(2)
    expect(previewed.preview.snapshot.sourceRevision).toBe(rendered.workspace.sourceRevision + 1)
    expect(previewed.history.undoStack).toHaveLength(0)
    expect(committed.source).toContain('中文 Touying Edited English first slide body.')
    expect(committed.source).not.toContain('中文 Touying English first slide body.')
    expect(committed.workspace.files[committed.workspace.mainFilePath]?.contents).toBe(
      committed.source
    )
    expect(committed.workspace.sourceRevision).toBe(rendered.workspace.sourceRevision + 1)
    expect(committed.history.undoStack[0]).toMatchObject({
      kind: 'source-patch',
      patch: {
        before: source,
        after: committed.source
      }
    })
  })

  test('source lens cancel restores original Chinese and English preview after a failed draft', () => {
    const source = '中文段落 English mixed words.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>中文段落 English mixed words.</text></svg>'
      }
    ])
    const start = source.indexOf('English')
    const end = start + 'English'.length
    const range = createSourceRangeForOffsets(rendered, start, end)
    const selected = applySelectedRenderedSelectionBoxes(applySelectedSourceRange(rendered, range), [
      { pageIndex: 0, x: 104, y: 120, width: 56, height: 16 }
    ])
    const failed = markEditorCompileFailed(
      applySourceLensPreviewDraft(selected, {
        range,
        replacement: '$ broken 中文'
      }),
      'failed to compile Typst source'
    )

    const cancelled = cancelSourceLensPreviewDraft(failed)

    expect(cancelled.source).toBe(source)
    expect(cancelled.workspace.files[cancelled.workspace.mainFilePath]?.contents).toBe(source)
    expect(cancelled.workspace.sourceRevision).toBe(rendered.workspace.sourceRevision)
    expect(cancelled.workspace.renderGeneration).toBe(rendered.workspace.renderGeneration)
    expect(cancelled.preview).toBe(rendered.preview)
    expect(cancelled.compileStatus).toBe('success')
    expect(cancelled.compileError).toBeNull()
    expect(cancelled.pendingSourcePatch).toBeNull()
    expect(cancelled.history.undoStack).toHaveLength(0)
    expect(cancelled.selectedSourceRange).toEqual(range)
    expect(cancelled.selectedRenderedSelectionBoxes).toEqual(selected.selectedRenderedSelectionBoxes)
  })


})
