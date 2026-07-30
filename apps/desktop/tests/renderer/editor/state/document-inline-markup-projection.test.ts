import { describe, expect, test } from 'vitest'
import type {
  DocumentInlineMarkup,
  SourceRange
} from '@tylina/document-intelligence'

import {
  applyDocumentInlineMarkupTargetProjection,
  clearDocumentInlineMarkupSourceProjection,
  createDocumentInlineMarkupSourceProjection,
  projectDocumentInlineMarkupSourceRange,
  rebaseDocumentInlineMarkupSourceProjection,
  restoreDocumentInlineMarkupSourceRange,
  restoreDocumentInlineMarkupTarget
} from '../../../../src/renderer/src/editor/state/document-inline-markup-projection'
import {
  createEditorCompileWorkspace,
  createInitialEditorState,
  createTestModeSnapshot
} from '../../../../src/renderer/src/editor/state'

const FILE_PATH = '/workspace/main.typ'

describe('document inline markup source projection', () => {
  test('uses escaped source around the real Typst markup pair', () => {
    const source = 'Before *strong* after'
    const strongStart = source.indexOf('*')
    const projection = createDocumentInlineMarkupSourceProjection({
      source,
      filePath: FILE_PATH,
      sourceRevision: 7,
      inlineMarkups: [
        inlineMarkup(source, 'strong', strongStart, strongStart + 1, strongStart + 7, strongStart + 8)
      ]
    })

    expect(projection).not.toBeNull()
    expect(projection?.projectedSource).toBe('Before \\**strong*\\* after')
    expect(projection?.projectedSource).not.toContain('svg')
    expect(projection?.markups[0]?.range).toEqual(
      sourceRange(source, strongStart, strongStart + 8)
    )
  })

  test('projects nested semantic pairs in Typst source order', () => {
    const source = '*_both_*'
    const projection = createDocumentInlineMarkupSourceProjection({
      source,
      filePath: FILE_PATH,
      sourceRevision: 3,
      inlineMarkups: [
        inlineMarkup(source, 'emph', 1, 2, 6, 7),
        inlineMarkup(source, 'strong', 0, 1, 7, 8)
      ]
    })

    expect(projection?.projectedSource).toBe('\\**\\__both_\\_*\\*')
  })

  test('maps canonical selections into projection offsets and marker hits back to content', () => {
    const source = '*strong*'
    const markup = inlineMarkup(source, 'strong', 0, 1, 7, 8)
    const projection = createDocumentInlineMarkupSourceProjection({
      source,
      filePath: FILE_PATH,
      sourceRevision: 1,
      inlineMarkups: [markup]
    })!

    const content = projectDocumentInlineMarkupSourceRange({
      projection,
      range: markup.contentRange
    })
    const wholePair = projectDocumentInlineMarkupSourceRange({
      projection,
      range: markup.range
    })
    expect(content?.start.offset).toBe(3)
    expect(content?.end.offset).toBe(9)
    expect(wholePair?.start.offset).toBe(0)
    expect(wholePair?.end.offset).toBe(projection.projectedSource.length)

    const openingHit = sourceRange(projection.projectedSource, 0, 2)
    const closingHit = sourceRange(
      projection.projectedSource,
      projection.projectedSource.length - 2,
      projection.projectedSource.length
    )
    expect(restoreDocumentInlineMarkupSourceRange({
      projection,
      canonicalSource: source,
      range: openingHit
    })).toEqual(sourceRange(source, 1, 1))
    expect(restoreDocumentInlineMarkupSourceRange({
      projection,
      canonicalSource: source,
      range: closingHit
    })).toEqual(sourceRange(source, 7, 7))
  })

  test('restores provider semantics for the real markup inside projected source', () => {
    const source = '*strong*'
    const projection = createDocumentInlineMarkupSourceProjection({
      source,
      filePath: FILE_PATH,
      sourceRevision: 1,
      inlineMarkups: [inlineMarkup(source, 'strong', 0, 1, 7, 8)]
    })!
    const projectedMarkup = inlineMarkup(
      projection.projectedSource,
      'strong',
      2,
      3,
      9,
      10
    )
    const restored = restoreDocumentInlineMarkupTarget({
      projection,
      canonicalSource: source,
      target: {
        kind: 'text',
        range: sourceRange(projection.projectedSource, 5, 5),
        textEditRange: projectedMarkup.contentRange,
        inlineMarkups: [projectedMarkup]
      }
    })

    expect(restored?.range).toEqual(sourceRange(source, 3, 3))
    expect(restored?.textEditRange).toEqual(sourceRange(source, 1, 7))
    expect(restored?.inlineMarkups?.[0]).toEqual(
      inlineMarkup(source, 'strong', 0, 1, 7, 8)
    )
  })

  test('keeps the projection through edits wholly inside every active content range', () => {
    const source = '*_both_*'
    const nextSource = '*_boXth_*'
    const projection = createDocumentInlineMarkupSourceProjection({
      source,
      filePath: FILE_PATH,
      sourceRevision: 4,
      inlineMarkups: [
        inlineMarkup(source, 'emph', 1, 2, 6, 7),
        inlineMarkup(source, 'strong', 0, 1, 7, 8)
      ]
    })!
    const rebased = rebaseDocumentInlineMarkupSourceProjection({
      projection,
      previousSource: source,
      nextSource,
      nextSourceRevision: 5,
      changes: [{ rangeOffset: 4, rangeLength: 0, text: 'X' }]
    })

    expect(rebased?.sourceRevision).toBe(5)
    expect(rebased?.projectedSource).toBe('\\**\\__boXth_\\_*\\*')
    expect(rebased?.markups[0]?.contentRange).toEqual(
      sourceRange(nextSource, 2, 7)
    )
    expect(rebased?.markups[0]?.openingMarkerRange).toEqual(
      sourceRange(nextSource, 1, 2)
    )
    expect(rebased?.markups[0]?.closingMarkerRange).toEqual(
      sourceRange(nextSource, 7, 8)
    )
  })

  test('closes rather than guessing when an edit touches a marker or empties the pair', () => {
    const source = '*strong*'
    const projection = createDocumentInlineMarkupSourceProjection({
      source,
      filePath: FILE_PATH,
      sourceRevision: 1,
      inlineMarkups: [inlineMarkup(source, 'strong', 0, 1, 7, 8)]
    })!

    expect(rebaseDocumentInlineMarkupSourceProjection({
      projection,
      previousSource: source,
      nextSource: 'strong*',
      nextSourceRevision: 2,
      changes: [{ rangeOffset: 0, rangeLength: 1, text: '' }]
    })).toBeNull()
    expect(rebaseDocumentInlineMarkupSourceProjection({
      projection,
      previousSource: source,
      nextSource: '**',
      nextSourceRevision: 2,
      changes: [{ rangeOffset: 1, rangeLength: 6, text: '' }]
    })).toBeNull()
  })

  test('rejects ranges that were not confirmed for their semantic marker kind', () => {
    const source = '_emph_'
    const wrongKind = inlineMarkup(source, 'strong', 0, 1, 5, 6)

    expect(createDocumentInlineMarkupSourceProjection({
      source,
      filePath: FILE_PATH,
      sourceRevision: 1,
      inlineMarkups: [wrongKind]
    })).toBeNull()
  })

  test('keeps canonical source untouched while compiling the projected Typst source', () => {
    const source = '*strong*'
    const state = createInitialEditorState(source)
    const filePath = state.workspace.mainFilePath
    const markup = inlineMarkup(source, 'strong', 0, 1, 7, 8, filePath)
    const projected = applyDocumentInlineMarkupTargetProjection(state, {
      kind: 'text',
      range: markup.contentRange,
      inlineMarkups: [markup]
    })
    const compileWorkspace = createEditorCompileWorkspace(projected)

    expect(
      projected.workspace.files[projected.workspace.mainFilePath]?.contents
    ).toBe(source)
    expect(
      compileWorkspace.files[compileWorkspace.mainFilePath]?.contents
    ).toBe('\\**strong*\\*')
    expect(compileWorkspace.sourceRevision).toBe(
      projected.workspace.sourceRevision + 1
    )
    expect(createTestModeSnapshot(projected).compileInputVariant).toBe(
      'inline-markup-source'
    )

    const cleared = clearDocumentInlineMarkupSourceProjection(projected)
    expect(
      createEditorCompileWorkspace(cleared).files[cleared.workspace.mainFilePath]?.contents
    ).toBe(source)
  })
})

function inlineMarkup(
  source: string,
  kind: DocumentInlineMarkup['kind'],
  start: number,
  contentStart: number,
  contentEnd: number,
  end: number,
  filePath = FILE_PATH
): DocumentInlineMarkup {
  return {
    kind,
    range: sourceRange(source, start, end, filePath),
    openingMarkerRange: sourceRange(source, start, contentStart, filePath),
    contentRange: sourceRange(source, contentStart, contentEnd, filePath),
    closingMarkerRange: sourceRange(source, contentEnd, end, filePath)
  }
}

function sourceRange(
  source: string,
  start: number,
  end: number,
  filePath = FILE_PATH
): SourceRange {
  return {
    filePath,
    start: sourcePosition(source, start, filePath),
    end: sourcePosition(source, end, filePath)
  }
}

function sourcePosition(
  source: string,
  offset: number,
  filePath = FILE_PATH
) {
  const prefix = source.slice(0, offset)
  const lastLineBreak = prefix.lastIndexOf('\n')
  return {
    path: filePath,
    line: [...prefix].filter((character) => character === '\n').length,
    column: lastLineBreak === -1 ? offset : offset - lastLineBreak - 1,
    offset
  }
}
