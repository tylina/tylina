import type { SourceRange } from '@tylina/document-intelligence'
import { describe, expect, test, vi } from 'vitest'

import {
  applyDocumentInlineMarkupTargetProjection,
  applyRenderedSvgPages,
  applySelectedRenderedPositions,
  applySelectedSourceRange,
  createInitialEditorState,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'
import {
  createDocumentVisualNavigationRequest,
  resolveDocumentVisualNavigationResult
} from '../../../../../packages/editor/src/document/document-visual-navigation'
import type {
  DocumentRenderedPositionPreference
} from '../../../../../packages/editor/src/document/use-rendered-source-feedback'

describe('Document visual navigation projection transitions', () => {
  test('maps one vertical target into the destination marker projection', async () => {
    const source = '*strong*\nnext'
    const state = renderedCaretState(source, 9, {
      pageIndex: 0, x: 54, y: 42, height: 10, kind: 'text'
    })
    const canonicalMarkup = {
      kind: 'strong' as const,
      markerProjection: 'escapedMarkup' as const,
      range: sourceRangeBetween(state, 0, 8),
      openingMarkerRange: sourceRangeBetween(state, 0, 1),
      contentRange: sourceRangeBetween(state, 1, 7),
      closingMarkerRange: sourceRangeBetween(state, 7, 8)
    }
    const preference: DocumentRenderedPositionPreference = {
      workspaceRootPath: state.workspace.rootPath,
      filePath: state.workspace.mainFilePath,
      offset: 9,
      pageIndex: 0,
      pagePoint: { x: 54, y: 37 },
      renderGeneration: state.workspace.renderGeneration,
      sourceRevision: state.workspace.sourceRevision + 1,
      verticalNavigation: {
        origin: { pageIndex: 0, x: 54, y: 42, height: 10 },
        preferredX: 50
      }
    }
    const visualRequest = createDocumentVisualNavigationRequest(
      state,
      'up',
      preference
    )!
    const projectedSource = '\\**strong*\\*\nnext'
    const query = vi.fn().mockResolvedValue({
      target: {
        kind: 'text',
        range: sourceRange(state, 4),
        inlineMarkups: [canonicalMarkup]
      },
      position: { pageIndex: 0, x: 58, y: 24, height: 10, kind: 'text' },
      preferredX: 54
    })
    const queryPositions = vi.fn(({ offset }) => Promise.resolve(
      offset === 13
        ? [textPosition(54, 42)]
        : [textPosition(50, 24)]
    ))

    const resolved = await resolveDocumentVisualNavigationResult({
      state,
      visualRequest,
      query,
      queryPositions
    })

    expect(query).toHaveBeenCalledOnce()
    expect(query.mock.calls[0]?.[0]).toEqual(expect.objectContaining({
      offset: 9,
      preferredX: 54,
      workspace: expect.objectContaining({
        files: expect.objectContaining({
          [state.workspace.mainFilePath]: expect.objectContaining({
            contents: source
          })
        })
      })
    }))
    expect(queryPositions.mock.calls.map(([request]) => request.offset))
      .toEqual([13, 6])
    expect(queryPositions).toHaveBeenCalledWith(expect.objectContaining({
      workspace: expect.objectContaining({
        files: expect.objectContaining({
          [state.workspace.mainFilePath]: expect.objectContaining({
            contents: projectedSource
          })
        })
      })
    }))
    expect(resolved?.result).toEqual(expect.objectContaining({
      target: expect.objectContaining({ range: sourceRange(state, 4) }),
      position: textPosition(50, 24),
      preferredX: 54
    }))
    expect(resolved?.workspace.sourceRevision)
      .toBe(state.workspace.sourceRevision + 1)
  })

  test('keeps code-mode raw navigation on canonical source', async () => {
    const source = '#let f(value) = value\n#f(`read()`)'
    const rawStart = source.indexOf('`')
    const contentStart = rawStart + 1
    const state = renderedCaretState(source, 8, textPosition(48, 20))
    const visualRequest = createDocumentVisualNavigationRequest(
      state,
      'down',
      null
    )!
    const targetRange = sourceRange(state, contentStart + 2)
    const query = vi.fn().mockResolvedValue({
      target: {
        kind: 'text',
        range: targetRange,
        inlineMarkups: [{
          kind: 'raw' as const,
          range: sourceRangeBetween(state, rawStart, rawStart + 8),
          openingMarkerRange: sourceRangeBetween(state, rawStart, contentStart),
          contentRange: sourceRangeBetween(state, contentStart, rawStart + 7),
          closingMarkerRange: sourceRangeBetween(state, rawStart + 7, rawStart + 8)
        }]
      },
      position: textPosition(48, 36),
      preferredX: 48
    })

    const resolved = await resolveDocumentVisualNavigationResult({
      state,
      visualRequest,
      query
    })

    expect(query).toHaveBeenCalledOnce()
    expect(resolved?.result.target.range).toEqual(targetRange)
    expect(resolved?.workspace.files[state.workspace.mainFilePath]?.contents)
      .toBe(source)
    expect(resolved?.workspace.sourceRevision).toBe(state.workspace.sourceRevision)
    expect(
      applyDocumentInlineMarkupTargetProjection(state, resolved!.result.target)
        .documentInlineMarkupProjection
    ).toBeNull()
  })

  test('rebases the visual column when leaving a marker projection', async () => {
    const source = '*strong*\nnext'
    const canonicalState = renderedCaretState(source, 4, textPosition(50, 24))
    const inlineMarkup = {
      kind: 'strong' as const,
      markerProjection: 'escapedMarkup' as const,
      range: sourceRangeBetween(canonicalState, 0, 8),
      openingMarkerRange: sourceRangeBetween(canonicalState, 0, 1),
      contentRange: sourceRangeBetween(canonicalState, 1, 7),
      closingMarkerRange: sourceRangeBetween(canonicalState, 7, 8)
    }
    const state = applyRenderedSvgPages(
      applyDocumentInlineMarkupTargetProjection(canonicalState, {
        kind: 'text',
        range: sourceRange(canonicalState, 4),
        inlineMarkups: [inlineMarkup]
      }),
      canonicalState.preview.svgPages
    )
    const visualRequest = createDocumentVisualNavigationRequest(
      state,
      'down',
      null
    )!
    const canonicalOrigin = textPosition(50, 24)
    const canonicalDestination = textPosition(50, 42)
    const queryPositions = vi.fn(({ offset }) => Promise.resolve(
      offset === 4 ? [canonicalOrigin] : [canonicalDestination]
    ))

    const resolved = await resolveDocumentVisualNavigationResult({
      state,
      visualRequest,
      query: vi.fn().mockResolvedValue({
        target: { kind: 'text', range: sourceRange(state, 13) },
        position: textPosition(54, 42),
        preferredX: 54
      }),
      queryPositions
    })

    expect(queryPositions).toHaveBeenNthCalledWith(1, expect.objectContaining({
      filePath: state.workspace.mainFilePath,
      offset: 4,
      workspace: expect.objectContaining({
        sourceRevision: state.workspace.sourceRevision,
        files: expect.objectContaining({
          [state.workspace.mainFilePath]: expect.objectContaining({
            contents: source
          })
        })
      })
    }))
    expect(queryPositions).toHaveBeenNthCalledWith(2, expect.objectContaining({
      offset: 9
    }))
    expect(resolved).toEqual(expect.objectContaining({
      workspace: expect.objectContaining({
        sourceRevision: state.workspace.sourceRevision
      }),
      result: expect.objectContaining({
        position: canonicalDestination,
        preferredX: canonicalOrigin.x,
        target: expect.objectContaining({
          range: expect.objectContaining({
            start: expect.objectContaining({ offset: 9 }),
            end: expect.objectContaining({ offset: 9 })
          })
        })
      })
    }))
  })
})

function renderedCaretState(
  source: string,
  offset: number,
  position: EditorState['selectedRenderedPositions'][number]
): EditorState {
  const initial = applyRenderedSvgPages(createInitialEditorState(source), [{
    pageIndex: 0,
    pageSize: { width: 595, height: 842 },
    svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
  }])
  return applySelectedRenderedPositions(
    applySelectedSourceRange(initial, sourceRange(initial, offset)),
    [position]
  )
}

function sourceRange(state: EditorState, offset: number): SourceRange {
  const filePath = state.workspace.mainFilePath
  return {
    filePath,
    start: { path: filePath, offset, line: 0, column: offset },
    end: { path: filePath, offset, line: 0, column: offset }
  }
}

function sourceRangeBetween(
  state: EditorState,
  startOffset: number,
  endOffset: number
): SourceRange {
  const start = sourceRange(state, startOffset)
  const end = sourceRange(state, endOffset)
  return { filePath: start.filePath, start: start.start, end: end.end }
}

function textPosition(x: number, y: number) {
  return { pageIndex: 0, x, y, height: 10, kind: 'text' as const }
}
