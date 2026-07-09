import { describe, expect, test } from 'vitest'

import {
  applyDocumentTextInput,
  applyRenderedSvgPages,
  applySelectedRenderedPositions,
  applySourceLensPreviewDraft,
  createInitialEditorState,
  createSourceRangeForSelection,
  type EditorState
} from '../../../src/renderer/src/editor/state'
import {
  canApplyEditorCompileResult,
  createEditorCompileQueueRequest
} from '../../../src/renderer/src/compile/flow'
import { createLatestOnlyAsyncQueue } from '../../../src/renderer/src/async/latest-only-queue'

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

  test('keeps Document input synchronous while slow compile runs only first and latest', async () => {
    const rendered = applyRenderedSvgPages(createInitialEditorState('Alpha\n'), [
      {
        pageIndex: 0,
        pageSize: { width: 100, height: 80 },
        svg: '<svg />'
      }
    ])
    let currentState = applySelectedRenderedPositions(
      {
        ...rendered,
        selectedSourceRange: sourceRange(rendered, 'Alpha'.length)
      },
      [{ pageIndex: 0, x: 40, y: 20, height: 16, kind: 'text' }]
    )
    const startedSources: string[] = []
    const appliedSources: string[] = []
    const completions = new Map<string, () => void>()
    const queue = createLatestOnlyAsyncQueue<ReturnType<typeof createEditorCompileQueueRequest>, void>({
      getKey: (request) => request.queueKey,
      async run(request) {
        startedSources.push(request.workspace.files[request.workspace.mainFilePath]?.contents ?? '')
        await new Promise<void>((resolve) => {
          completions.set(request.queueKey, resolve)
        })
      },
      onResolve(request) {
        if (canApplyEditorCompileResult(currentState, request)) {
          appliedSources.push(
            request.workspace.files[request.workspace.mainFilePath]?.contents ?? ''
          )
        }
      },
      onReject() {
        throw new Error('Document compile queue request should not reject in this test')
      }
    })

    for (const text of ['t', 'e', 's', 't']) {
      currentState = applyDocumentTextInput(currentState, text)
      queue.enqueue(createEditorCompileQueueRequest(currentState))
    }
    await flushAsyncQueue()

    expect(currentState.source).toBe('Alphatest\n')
    expect(startedSources).toEqual(['Alphat\n'])
    expect(appliedSources).toEqual([])

    const firstRequestKey = [...completions.keys()][0]
    expect(firstRequestKey).toBeDefined()
    completions.get(firstRequestKey ?? '')?.()
    await flushAsyncQueue()

    expect(startedSources).toEqual(['Alphat\n', 'Alphatest\n'])
    expect(appliedSources).toEqual([])

    const latestRequestKey = [...completions.keys()].at(-1)
    expect(latestRequestKey).toBeDefined()
    completions.get(latestRequestKey ?? '')?.()
    await flushAsyncQueue()

    expect(appliedSources).toEqual(['Alphatest\n'])
  })

  test('keeps source lens draft synchronous while slow compile runs only first and latest', async () => {
    const rendered = applyRenderedSvgPages(createInitialEditorState('Alpha Beta\n'), [
      {
        pageIndex: 0,
        pageSize: { width: 100, height: 80 },
        svg: '<svg />'
      }
    ])
    const insertionRange = sourceRange(rendered, 'Alpha'.length)
    let currentState = rendered
    const startedSources: string[] = []
    const appliedSources: string[] = []
    const completions = new Map<string, () => void>()
    const queue = createLatestOnlyAsyncQueue<ReturnType<typeof createEditorCompileQueueRequest>, void>({
      getKey: (request) => request.queueKey,
      async run(request) {
        startedSources.push(request.workspace.files[request.workspace.mainFilePath]?.contents ?? '')
        await new Promise<void>((resolve) => {
          completions.set(request.queueKey, resolve)
        })
      },
      onResolve(request) {
        if (canApplyEditorCompileResult(currentState, request)) {
          appliedSources.push(
            request.workspace.files[request.workspace.mainFilePath]?.contents ?? ''
          )
        }
      },
      onReject() {
        throw new Error('Source lens compile queue request should not reject in this test')
      }
    })

    for (const replacement of ['t', 'te', 'tes', 'test']) {
      currentState = applySourceLensPreviewDraft(currentState, {
        range: insertionRange,
        replacement
      })
      queue.enqueue(createEditorCompileQueueRequest(currentState))
    }
    await flushAsyncQueue()

    expect(currentState.source).toBe('Alpha Beta\n')
    expect(createEditorCompileQueueRequest(currentState).workspace.files[
      currentState.workspace.mainFilePath
    ]?.contents).toBe('Alphatest Beta\n')
    expect(startedSources).toEqual(['Alphat Beta\n'])
    expect(appliedSources).toEqual([])

    const firstRequestKey = [...completions.keys()][0]
    expect(firstRequestKey).toBeDefined()
    completions.get(firstRequestKey ?? '')?.()
    await flushAsyncQueue()

    expect(startedSources).toEqual(['Alphat Beta\n', 'Alphatest Beta\n'])
    expect(appliedSources).toEqual([])

    const latestRequestKey = [...completions.keys()].at(-1)
    expect(latestRequestKey).toBeDefined()
    completions.get(latestRequestKey ?? '')?.()
    await flushAsyncQueue()

    expect(appliedSources).toEqual(['Alphatest Beta\n'])
  })
})

async function flushAsyncQueue(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
}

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
