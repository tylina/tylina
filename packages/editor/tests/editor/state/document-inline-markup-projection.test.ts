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
} from '../../../src/editor/state/document-inline-markup-projection'
import {
  applyDocumentPlaceholderAnchorRange,
  createEditorCompileWorkspace,
  createInitialEditorState,
  createTestModeSnapshot
} from '../../../src/editor/state'

const FILE_PATH = '/workspace/main.typ'

describe('document inline markup source projection', () => {
  test('replaces each canonical marker with a source-backed edit segment', () => {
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
    expect(projection?.segments).toMatchObject([
      {
        role: 'opening',
        canonicalStartOffset: strongStart,
        canonicalEndOffset: strongStart + 1,
        projectedVisibleStartOffset: strongStart,
        projectedVisibleEndOffset: strongStart + 2
      },
      {
        role: 'closing',
        canonicalStartOffset: strongStart + 7,
        canonicalEndOffset: strongStart + 8,
        projectedVisibleStartOffset: strongStart + 10,
        projectedVisibleEndOffset: strongStart + 12
      }
    ])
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

  test('keeps every source boundary of a multi-backtick raw marker', () => {
    const source = '``a`b``'
    const markup = inlineMarkup(source, 'raw', 0, 2, 5, 7)
    const projection = createDocumentInlineMarkupSourceProjection({
      source,
      filePath: FILE_PATH,
      sourceRevision: 1,
      inlineMarkups: [markup]
    })!

    expect(projection.projectedSource).toBe('\\`\\```a`b``\\`\\`')
    for (const [canonicalOffset, projectedOffset] of [
      [0, 0],
      [1, 2],
      [2, 6],
      [5, 9],
      [6, 13],
      [7, 15]
    ] as const) {
      const projected = projectDocumentInlineMarkupSourceRange({
        projection,
        range: sourceRange(source, canonicalOffset, canonicalOffset)
      })
      expect(projected?.start.offset).toBe(projectedOffset)
      expect(restoreDocumentInlineMarkupSourceRange({
        projection,
        canonicalSource: source,
        range: projected!
      })).toEqual(sourceRange(source, canonicalOffset, canonicalOffset))
    }
  })

  test('projects a pair-exit caret after the visible closing marker', () => {
    const source = '`test`'
    const markup = inlineMarkup(source, 'raw', 0, 1, 5, 6)
    const projection = createDocumentInlineMarkupSourceProjection({
      source,
      filePath: FILE_PATH,
      sourceRevision: 1,
      inlineMarkups: [markup]
    })!

    const projectedCaret = projectDocumentInlineMarkupSourceRange({
      projection,
      range: sourceRange(source, source.length, source.length)
    })

    expect(projectedCaret).toEqual(sourceRange(
      projection.projectedSource,
      projection.projectedSource.length,
      projection.projectedSource.length
    ))
    expect(restoreDocumentInlineMarkupSourceRange({
      projection,
      canonicalSource: source,
      range: projectedCaret!
    })).toEqual(sourceRange(source, source.length, source.length))
  })

  test('refuses raw marker escaping without a provider-confirmed markup projection', () => {
    const source = '#let f(value) = value\n#f(`read()`)'
    const pairStart = source.indexOf('`')
    const projection = createDocumentInlineMarkupSourceProjection({
      source,
      filePath: FILE_PATH,
      sourceRevision: 1,
      inlineMarkups: [
        inlineMarkup(
          source,
          'raw',
          pairStart,
          pairStart + 1,
          pairStart + 7,
          pairStart + 8,
          FILE_PATH,
          false
        )
      ]
    })

    expect(projection).toBeNull()
  })

  test('maps visible marker glyphs back to their canonical source markers', () => {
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
    })).toEqual(sourceRange(source, 0, 1))
    expect(restoreDocumentInlineMarkupSourceRange({
      projection,
      canonicalSource: source,
      range: closingHit
    })).toEqual(sourceRange(source, 7, 8))
  })

  test('gives every canonical marker boundary a stable projected caret stop', () => {
    const source = '*strong*'
    const markup = inlineMarkup(source, 'strong', 0, 1, 7, 8)
    const projection = createDocumentInlineMarkupSourceProjection({
      source,
      filePath: FILE_PATH,
      sourceRevision: 1,
      inlineMarkups: [markup]
    })!

    for (const [canonicalOffset, projectedOffset] of [
      [0, 0],
      [1, 3],
      [7, 9],
      [8, 12]
    ] as const) {
      const canonicalCaret = sourceRange(
        source,
        canonicalOffset,
        canonicalOffset
      )
      const projectedCaret = projectDocumentInlineMarkupSourceRange({
        projection,
        range: canonicalCaret
      })
      expect(projectedCaret).toEqual(
        sourceRange(
          projection.projectedSource,
          projectedOffset,
          projectedOffset
        )
      )
      expect(restoreDocumentInlineMarkupSourceRange({
        projection,
        canonicalSource: source,
        range: projectedCaret!
      })).toEqual(canonicalCaret)
    }
  })

  test('maps the visible side of each escaped marker back to the matching source boundary', () => {
    const source = '*strong*'
    const markup = inlineMarkup(source, 'strong', 0, 1, 7, 8)
    const projection = createDocumentInlineMarkupSourceProjection({
      source,
      filePath: FILE_PATH,
      sourceRevision: 1,
      inlineMarkups: [markup]
    })!

    expect(restoreDocumentInlineMarkupSourceRange({
      projection,
      canonicalSource: source,
      range: sourceRange(projection.projectedSource, 1, 1)
    })).toEqual(sourceRange(source, 1, 1))
    expect(restoreDocumentInlineMarkupSourceRange({
      projection,
      canonicalSource: source,
      range: sourceRange(
        projection.projectedSource,
        projection.projectedSource.length - 1,
        projection.projectedSource.length - 1
      )
    })).toEqual(sourceRange(source, source.length, source.length))
  })

  test('normalizes a whole content selection to its semantic marker pair', () => {
    const source = '*strong*'
    const markup = inlineMarkup(source, 'strong', 0, 1, 7, 8)
    const projection = createDocumentInlineMarkupSourceProjection({
      source,
      filePath: FILE_PATH,
      sourceRevision: 1,
      inlineMarkups: [markup]
    })!

    expect(restoreDocumentInlineMarkupSourceRange({
      projection,
      canonicalSource: source,
      range: sourceRange(projection.projectedSource, 3, 9)
    })).toEqual(markup.range)
    expect(restoreDocumentInlineMarkupSourceRange({
      projection,
      canonicalSource: source,
      range: sourceRange(projection.projectedSource, 4, 7)
    })).toEqual(sourceRange(source, 2, 5))
    expect(restoreDocumentInlineMarkupSourceRange({
      projection,
      canonicalSource: source,
      range: sourceRange(projection.projectedSource, 1, 2)
    })).toEqual(markup.openingMarkerRange)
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

  test('keeps marker editing at pair boundaries and clears it after moving out', () => {
    const source = 'Before *strong* after'
    const state = createInitialEditorState(source)
    const filePath = state.workspace.mainFilePath
    const start = source.indexOf('*')
    const markup = inlineMarkup(
      source,
      'strong',
      start,
      start + 1,
      start + 7,
      start + 8,
      filePath
    )
    const projected = applyDocumentInlineMarkupTargetProjection(state, {
      kind: 'text',
      range: markup.contentRange,
      inlineMarkups: [markup]
    })

    const atClosingExit = applyDocumentInlineMarkupTargetProjection(projected, {
      kind: 'text',
      range: sourceRange(source, start + 8, start + 8, filePath)
    })
    expect(atClosingExit.documentInlineMarkupProjection).not.toBeNull()

    const outside = applyDocumentInlineMarkupTargetProjection(atClosingExit, {
      kind: 'text',
      range: sourceRange(source, start + 9, start + 9, filePath)
    })
    expect(outside.documentInlineMarkupProjection).toBeNull()
    expect(
      createEditorCompileWorkspace(outside).files[filePath]?.contents
    ).toBe(source)
  })

  test('switches from an active projection to a different nested markup target', () => {
    const source = 'First *one*, then *outer _two_ end*.'
    const state = createInitialEditorState(source)
    const filePath = state.workspace.mainFilePath
    const firstStart = source.indexOf('*')
    const firstEnd = source.indexOf('*', firstStart + 1)
    const outerStart = source.indexOf('*', firstEnd + 1)
    const outerEnd = source.indexOf('*', outerStart + 1) + 1
    const innerStart = source.indexOf('_')
    const innerEnd = source.indexOf('_', innerStart + 1) + 1
    const firstMarkup = inlineMarkup(
      source,
      'strong',
      firstStart,
      firstStart + 1,
      firstStart + 4,
      firstStart + 5,
      filePath
    )
    const active = applyDocumentInlineMarkupTargetProjection(state, {
      kind: 'text',
      range: firstMarkup.contentRange,
      inlineMarkups: [firstMarkup]
    })
    const projection = active.documentInlineMarkupProjection!
    const canonicalInner = inlineMarkup(
      source,
      'emph',
      innerStart,
      innerStart + 1,
      innerEnd - 1,
      innerEnd,
      filePath
    )
    const canonicalOuter = inlineMarkup(
      source,
      'strong',
      outerStart,
      outerStart + 1,
      outerEnd - 1,
      outerEnd,
      filePath
    )
    const projectMarkup = (markup: DocumentInlineMarkup): DocumentInlineMarkup => ({
      ...markup,
      range: projectDocumentInlineMarkupSourceRange({ projection, range: markup.range })!,
      openingMarkerRange: projectDocumentInlineMarkupSourceRange({
        projection,
        range: markup.openingMarkerRange
      })!,
      contentRange: projectDocumentInlineMarkupSourceRange({
        projection,
        range: markup.contentRange
      })!,
      closingMarkerRange: projectDocumentInlineMarkupSourceRange({
        projection,
        range: markup.closingMarkerRange
      })!
    })
    const projectedInner = projectMarkup(canonicalInner)
    const restoredTarget = restoreDocumentInlineMarkupTarget({
      projection,
      canonicalSource: source,
      target: {
        kind: 'text',
        range: projectedInner.contentRange,
        inlineMarkups: [projectedInner, projectMarkup(canonicalOuter)]
      }
    })!
    const switched = applyDocumentInlineMarkupTargetProjection(active, restoredTarget)

    expect(restoredTarget.inlineMarkups).toEqual([
      canonicalInner,
      canonicalOuter
    ])
    expect(switched.documentInlineMarkupProjection?.markups).toEqual([
      canonicalInner,
      canonicalOuter
    ])
    expect(switched.documentInlineMarkupProjection?.projectedSource).toBe(
      'First *one*, then \\**outer \\__two_\\_ end*\\*.'
    )
  })

  test('never keeps an inline projection behind a placeholder anchor', () => {
    const source = '*strong*'
    const state = createInitialEditorState(source)
    const filePath = state.workspace.mainFilePath
    const markup = inlineMarkup(
      source,
      'strong',
      0,
      1,
      source.length - 1,
      source.length,
      filePath
    )
    const projected = applyDocumentInlineMarkupTargetProjection(state, {
      kind: 'text',
      range: markup.contentRange,
      inlineMarkups: [markup]
    })
    const anchored = applyDocumentPlaceholderAnchorRange(
      projected,
      sourceRange(source, source.length, source.length, filePath)
    )

    expect(anchored.documentAnchor?.kind).toBe('document-anchor-preview')
    expect(anchored.documentInlineMarkupProjection).toBeNull()
    expect(createTestModeSnapshot(anchored).compileInputVariant).toBe(
      'document-anchor'
    )
    expect(createTestModeSnapshot(anchored).mainSourceLength).toBe(source.length)
  })
})

function inlineMarkup(
  source: string,
  kind: DocumentInlineMarkup['kind'],
  start: number,
  contentStart: number,
  contentEnd: number,
  end: number,
  filePath = FILE_PATH,
  projectable = true
): DocumentInlineMarkup {
  return {
    kind,
    range: sourceRange(source, start, end, filePath),
    openingMarkerRange: sourceRange(source, start, contentStart, filePath),
    contentRange: sourceRange(source, contentStart, contentEnd, filePath),
    closingMarkerRange: sourceRange(source, contentEnd, end, filePath),
    ...(projectable ? { markerProjection: 'escapedMarkup' as const } : {})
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
