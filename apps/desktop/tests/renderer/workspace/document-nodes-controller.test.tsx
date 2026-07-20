// @vitest-environment happy-dom

import { act, useRef, useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import type { TylinaApi } from '../../../src/shared/document-intelligence'
import {
  applyRenderedSvgPages,
  createInitialEditorState,
  type EditorState
} from '../../../src/renderer/src/editor/state'
import { EditorSourceRuntime } from '../../../src/renderer/src/editor/source-repository/editor-source-runtime'
import { initializeTylinaMonacoServices } from '../../../src/renderer/src/editor/source-repository/monaco-workspace-edit-bridge'
import {
  type DocumentNodeMoveOutcome,
  useDocumentNodesController
} from '../../../src/renderer/src/workspace/use-document-nodes-controller'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let container: HTMLDivElement | null = null
let root: ReturnType<typeof createRoot> | null = null
let runtime: EditorSourceRuntime | null = null
let harness: {
  controller: ReturnType<typeof useDocumentNodesController>
  state: EditorState
  setState: Dispatch<SetStateAction<EditorState>>
} | null = null

beforeAll(() => initializeTylinaMonacoServices())

afterEach(() => {
  act(() => {
    root?.unmount()
    container?.remove()
  })
  runtime?.dispose()
  for (const model of monaco.editor.getModels()) model.dispose()
  container = null
  root = null
  runtime = null
  harness = null
})

describe('document nodes controller', () => {
  test('applies one provider move plan as one undoable canonical transaction', async () => {
    const source = '= One\n\nTwo'
    const nextSource = 'Two\n\n= One'
    const initial = createInitialEditorState(source)
    const api = createApi({
      edits: [{ startOffset: 0, endOffset: source.length, replacement: nextSource }],
      selectionStartOffset: 5,
      selectionEndOffset: nextSource.length
    })
    await renderHarness(initial, api)

    let outcome: DocumentNodeMoveOutcome | undefined
    await act(async () => {
      outcome = await harness?.controller.moveNode({
        filePath: initial.workspace.mainFilePath,
        sourceRevision: initial.workspace.sourceRevision,
        nodeId: 'root.0',
        targetId: 'root.1',
        position: 'after'
      })
    })

    expect(outcome).toEqual({ status: 'applied' })
    expect(readSource()).toBe(nextSource)
    expect(harness?.state.selectedSourceRange?.start.offset).toBe(5)
    expect(harness?.state.selectedSourceRange?.end.offset).toBe(nextSource.length)

    await act(async () => {
      await runtime?.repository.undo(initial.workspace.mainFilePath)
    })
    expect(readSource()).toBe(source)
  })

  test('rejects a delayed move plan after canonical source changes', async () => {
    const source = '= One\n\nTwo'
    const initial = createInitialEditorState(source)
    const deferred = createDeferred<{
      edits: { startOffset: number; endOffset: number; replacement: string }[]
      selectionStartOffset: number
      selectionEndOffset: number
    } | null>()
    await renderHarness(initial, {
      prepareDocumentNodeMove: vi.fn(() => deferred.promise),
      prepareSourceCommand: vi.fn(async () => null),
      renderedSelectionBoxesForSourceRange: vi.fn(async () => [])
    })

    let move: Promise<unknown> | undefined
    act(() => {
      move = harness?.controller.moveNode({
        filePath: initial.workspace.mainFilePath,
        sourceRevision: initial.workspace.sourceRevision,
        nodeId: 'root.0',
        targetId: 'root.1',
        position: 'after'
      })
    })
    const snapshot = runtime!.repository.getSnapshot()
    const file = snapshot.files.get(snapshot.mainFilePath)!
    runtime!.repository.applyWorkspaceTextEdit({
      workspaceId: snapshot.id,
      workspaceRevision: snapshot.revision,
      label: 'Concurrent edit',
      code: 'test.concurrent',
      files: [{
        filePath: snapshot.mainFilePath,
        fileVersion: file.version,
        edits: [{ start: source.length, end: source.length, insert: '!' }]
      }]
    })

    await act(async () => {
      deferred.resolve({
        edits: [{ startOffset: 0, endOffset: source.length, replacement: 'Two\n\n= One' }],
        selectionStartOffset: 5,
        selectionEndOffset: source.length
      })
      await move
    })

    await expect(move).resolves.toEqual({ status: 'stale' })
    expect(readSource()).toBe(`${source}!`)
  })

  test('rejects intents from an older node projection before provider planning', async () => {
    const source = '= One\n\nTwo'
    const initial = createInitialEditorState(source)
    const api = createApi(null)
    await renderHarness(initial, api)

    await expect(harness?.controller.moveNode({
      filePath: initial.workspace.mainFilePath,
      sourceRevision: initial.workspace.sourceRevision + 1,
      nodeId: 'root.0',
      targetId: 'root.1',
      position: 'after'
    })).resolves.toEqual({ status: 'stale' })
    await expect(harness?.controller.insertNodeBelow({
      filePath: initial.workspace.mainFilePath,
      sourceRevision: initial.workspace.sourceRevision + 1,
      range: {
        filePath: initial.workspace.mainFilePath,
        start: {
          path: initial.workspace.mainFilePath,
          line: 0,
          column: 0,
          offset: 0
        },
        end: {
          path: initial.workspace.mainFilePath,
          line: 0,
          column: 5,
          offset: 5
        }
      }
    })).resolves.toEqual({ status: 'stale' })
    expect(api.prepareDocumentNodeMove).not.toHaveBeenCalled()
    expect(api.prepareSourceCommand).not.toHaveBeenCalled()
  })

  test('maps node hover to exact current-render boxes and clears it explicitly', async () => {
    const source = '= One\n\nTwo'
    const initial = applyRenderedSvgPages(createInitialEditorState(source), [{
      pageIndex: 0,
      pageSize: { width: 100, height: 100 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
    }])
    const boxes = [{ pageIndex: 0, x: 3, y: 4, width: 40, height: 12 }]
    const api = createApi(null, boxes)
    await renderHarness(initial, api)

    await act(async () => {
      harness?.controller.previewNode({
        filePath: initial.workspace.mainFilePath,
        start: { path: initial.workspace.mainFilePath, line: 0, column: 0, offset: 0 },
        end: { path: initial.workspace.mainFilePath, line: 0, column: 5, offset: 5 }
      })
      await Promise.resolve()
    })

    expect(harness?.controller.previewBoxes).toEqual(boxes)
    act(() => harness?.controller.previewNode(null))
    expect(harness?.controller.previewBoxes).toEqual([])
  })

  test('inserts a real paragraph below a node and opens Quick Insert after remapping', async () => {
    const source = 'Alpha\n\nBeta'
    const initial = createInitialEditorState(source)
    const requestDocumentFocus = vi.fn()
    const requestQuickInsert = vi.fn()
    const api = createApi(null, [], {
      edits: [{ startOffset: 5, endOffset: 5, replacement: '\n' }],
      selectionStartOffset: 6,
      selectionEndOffset: 6
    })
    await renderHarness(initial, api, { requestDocumentFocus, requestQuickInsert })

    await act(async () => {
      await harness?.controller.insertNodeBelow({
        filePath: initial.workspace.mainFilePath,
        sourceRevision: initial.workspace.sourceRevision,
        range: {
          filePath: initial.workspace.mainFilePath,
          start: {
            path: initial.workspace.mainFilePath,
            line: 0,
            column: 0,
            offset: 0
          },
          end: {
            path: initial.workspace.mainFilePath,
            line: 0,
            column: 5,
            offset: 5
          }
        }
      })
    })

    expect(readSource()).toBe('Alpha\n\n\nBeta')
    expect(harness?.state.selectedSourceRange?.start.offset).toBe(6)
    expect(harness?.state.documentAnchor).not.toBeNull()
    expect(requestDocumentFocus).toHaveBeenCalledOnce()
    expect(requestQuickInsert).not.toHaveBeenCalled()

    act(() => harness?.setState((state) => ({
      ...state,
      selectedRenderedPositions: [{
        pageIndex: 0,
        x: 10,
        y: 20,
        height: 10,
        kind: 'text'
      }]
    })))
    expect(requestQuickInsert).toHaveBeenCalledOnce()

    await act(async () => {
      await runtime?.repository.undo(initial.workspace.mainFilePath)
    })
    expect(readSource()).toBe(source)
  })
})

async function renderHarness(
  initialState: EditorState,
  api: Pick<
    TylinaApi['documentIntelligence'],
    | 'prepareDocumentNodeMove'
    | 'prepareSourceCommand'
    | 'renderedSelectionBoxesForSourceRange'
  >,
  callbacks: {
    requestDocumentFocus?: () => void
    requestQuickInsert?: () => void
  } = {}
): Promise<void> {
  runtime = new EditorSourceRuntime({ workspace: initialState.workspace })
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)

  function Harness(): null {
    const [state, setState] = useState(initialState)
    const stateRef = useRef(state)
    stateRef.current = state
    const controller = useDocumentNodesController({
      api,
      hasActiveSourceLens: () => false,
      editorState: state,
      editorStateRef: stateRef,
      setEditorState: setState,
      sourceRepository: () => runtime!.repository,
      requestDocumentFocus: callbacks.requestDocumentFocus ?? (() => undefined),
      requestQuickInsert: callbacks.requestQuickInsert ?? (() => undefined)
    })
    harness = { controller, state, setState }
    return null
  }

  await act(async () => root?.render(<Harness />))
}

function createApi(
  plan: Awaited<ReturnType<TylinaApi['documentIntelligence']['prepareDocumentNodeMove']>>,
  boxes: Awaited<
    ReturnType<TylinaApi['documentIntelligence']['renderedSelectionBoxesForSourceRange']>
  > = [],
  sourceCommandPlan: Awaited<
    ReturnType<TylinaApi['documentIntelligence']['prepareSourceCommand']>
  > = null
): Pick<
  TylinaApi['documentIntelligence'],
  | 'prepareDocumentNodeMove'
  | 'prepareSourceCommand'
  | 'renderedSelectionBoxesForSourceRange'
> {
  return {
    prepareDocumentNodeMove: vi.fn(async () => plan),
    prepareSourceCommand: vi.fn(async () => sourceCommandPlan),
    renderedSelectionBoxesForSourceRange: vi.fn(async () => boxes)
  }
}

function readSource(): string | undefined {
  const snapshot = runtime?.repository.getSnapshot()
  return snapshot?.files.get(snapshot.mainFilePath)?.text.getText()
}

function createDeferred<T>(): {
  promise: Promise<T>
  resolve(value: T): void
} {
  let resolve: (value: T) => void = () => undefined
  const promise = new Promise<T>((innerResolve) => {
    resolve = innerResolve
  })
  return { promise, resolve }
}
