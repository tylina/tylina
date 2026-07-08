import { describe, expect, test } from 'vitest'

import {
  applyDocumentTextInput,
  applyRenderedSvgPages,
  applySelectedRenderedPositions,
  createInitialEditorState,
  createSourceRangeForSelection,
  type EditorState
} from '../../src/renderer/src/editor-state'
import {
  canApplyEditorCompileResult,
  createEditorCompileQueueRequest
} from '../../src/renderer/src/editor-compile-flow'

describe('editor compile flow', () => {
  test('creates compile requests from the latest editable source state', () => {
    const rendered = applyRenderedSvgPages(createInitialEditorState('Alpha.\n'), [
      {
        pageIndex: 0,
        pageSize: { width: 100, height: 80 },
        svg: '<svg />'
      }
    ])
    const selected = applySelectedRenderedPositions(
      {
        ...rendered,
        selectedSourceRange: sourceRange(rendered, 'Alpha'.length)
      },
      [{ pageIndex: 0, x: 40, y: 20, height: 16, kind: 'text' }]
    )
    const firstDraft = applyDocumentTextInput(selected, ' one')
    const secondDraft = applyDocumentTextInput(firstDraft, ' two')

    const request = createEditorCompileQueueRequest(secondDraft)

    expect(request.workspace.files[request.workspace.mainFilePath]?.contents).toBe(
      'Alpha one two.\n'
    )
    expect(request.sourceRevision).toBe(secondDraft.workspace.sourceRevision + 1)
    expect(request.requestKey).toContain('Alpha one two.')
    expect(request.queueKey).toContain(request.requestKey)
    expect(request.baseSourceRevision).toBe(rendered.preview.snapshot.sourceRevision)
    expect(request.queueKey).toContain(`base:${rendered.preview.snapshot.sourceRevision}`)
  })

  test('can request a full incremental SVG frame for the current rendered source', () => {
    const rendered = applyRenderedSvgPages(createInitialEditorState('Alpha.\n'), [
      {
        pageIndex: 0,
        pageSize: { width: 100, height: 80 },
        svg: '<svg />'
      }
    ])

    const normalRequest = createEditorCompileQueueRequest(rendered)
    const fullRequest = createEditorCompileQueueRequest(rendered, { forceFullRender: true })

    expect(normalRequest.requestKey).toBe(fullRequest.requestKey)
    expect(canApplyEditorCompileResult(rendered, fullRequest)).toBe(true)
    expect(normalRequest.baseSourceRevision).toBe(rendered.preview.snapshot.sourceRevision)
    expect(fullRequest.baseSourceRevision).toBeNull()
    expect(normalRequest.queueKey).not.toBe(fullRequest.queueKey)
    expect(fullRequest.queueKey).toContain('base:full')
  })

  test('rejects stale compile results after a newer source edit is queued', () => {
    const rendered = applyRenderedSvgPages(createInitialEditorState('Alpha.\n'), [
      {
        pageIndex: 0,
        pageSize: { width: 100, height: 80 },
        svg: '<svg />'
      }
    ])
    const selected = applySelectedRenderedPositions(
      {
        ...rendered,
        selectedSourceRange: sourceRange(rendered, 'Alpha'.length)
      },
      [{ pageIndex: 0, x: 40, y: 20, height: 16, kind: 'text' }]
    )
    const staleDraft = applyDocumentTextInput(selected, ' stale')
    const latestDraft = applyDocumentTextInput(staleDraft, ' latest')
    const staleRequest = createEditorCompileQueueRequest(staleDraft)
    const latestRequest = createEditorCompileQueueRequest(latestDraft)

    expect(canApplyEditorCompileResult(latestDraft, staleRequest)).toBe(false)
    expect(canApplyEditorCompileResult(latestDraft, latestRequest)).toBe(true)
  })
})

function sourceRange(
  state: EditorState,
  startOffset: number,
  endOffset = startOffset
): NonNullable<EditorState['selectedSourceRange']> {
  const range = createSourceRangeForSelection({
    source: state.source,
    mainFilePath: state.workspace.mainFilePath,
    selection: {
      start: startOffset,
      end: endOffset
    }
  })

  if (!range) {
    throw new Error(`Invalid test source range: ${startOffset}..${endOffset}`)
  }

  return range
}
