// @vitest-environment happy-dom
import { requireMainFile } from '../helpers/main-file'
import { act, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  applySelectedSourceRange,
  createInitialEditorState,
  createSourceRangeForSelection,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'
import { EditorSourceRuntime } from '../../../../../packages/editor/src/editor/source-repository/editor-source-runtime'
import { initializeTylinaMonacoServices } from '../../../../../packages/editor/src/editor/source-repository/monaco-workspace-edit-bridge'
import {
  useQuiverController,
  type QuiverToolState
} from '../../../../../packages/editor/src/quiver/use-quiver-controller'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let container: HTMLDivElement | null = null
let root: ReturnType<typeof createRoot> | null = null
let runtime: EditorSourceRuntime | null = null
let harness: {
  controller: ReturnType<typeof useQuiverController>
  state: EditorState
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

describe('Quiver controller', () => {
  test('previews and commits the exact provider plan at the captured Document caret', async () => {
    const initial = createCaretState('AB', 1)
    const prepareSourceEdit = vi.fn(async (request: { replacement: string }) => ({
      replacement: `${request.replacement}\n`
    }))
    await renderHarness(initial, createApi({ prepareSourceEdit }))

    await act(async () => harness?.controller.open())
    await act(async () => {
      await harness?.controller.preview({
        requestId: 1,
        source: '#align(center, diagram({}))',
        incompatibilities: []
      })
    })

    expect(prepareSourceEdit).toHaveBeenCalledWith(expect.objectContaining({
      filePath: initial.workspace.mainFilePath,
      startOffset: 1,
      endOffset: 1
    }))
    expect(harness?.controller.toolState.stage).toBe('ready')
    const plannedReplacement = harness?.controller.toolState.draft?.edit.replacement
    expect(plannedReplacement).toContain('@preview/fletcher:0.5.8')

    act(() => harness?.controller.insert())
    expect(readSource()).toBe(`A${plannedReplacement}B`)
    expect(harness?.controller.isOpen).toBe(false)

    await act(async () => {
      await runtime?.repository.undo(initial.workspace.mainFilePath)
    })
    expect(readSource()).toBe('AB')
  })

  test('rejects insertion if canonical source changes after preview', async () => {
    const initial = createCaretState('AB', 1)
    await renderHarness(initial, createApi())
    await act(async () => harness?.controller.open())
    await act(async () => {
      await harness?.controller.preview({
        requestId: 2,
        source: '#align(center, diagram({}))',
        incompatibilities: []
      })
    })
    expect(harness?.controller.toolState.stage).toBe('ready')

    const snapshot = runtime!.repository.getSnapshot()
    runtime!.repository.applyDocumentTextEdit({
      workspaceId: snapshot.id,
      workspaceRevision: snapshot.revision,
      filePath: requireMainFile(snapshot),
      fileVersion: snapshot.files.get(requireMainFile(snapshot))?.version ?? -1,
      edits: [{ start: 2, end: 2, insert: '!' }],
      operation: { kind: 'typing', text: '!' },
      beforeSelection: { anchor: 2, head: 2 },
      afterSelection: { anchor: 3, head: 3 }
    })

    act(() => harness?.controller.insert())
    expect(readSource()).toBe('AB!')
    expect(harness?.controller.toolState).toMatchObject({
      stage: 'error',
      issue: { code: 'stale' }
    } satisfies Partial<QuiverToolState>)
  })

  test('queues insertion until the current diagram draft compiles successfully', async () => {
    const initial = createCaretState('AB', 1)
    const deferred = createDeferred<Array<{
      pageIndex: number
      pageSize: { width: number; height: number }
      svg: string
    }>>()
    await renderHarness(initial, createApi({
      compileToSvgPages: vi.fn(() => deferred.promise)
    }))
    await act(async () => harness?.controller.open())

    let previewPromise: Promise<void> | undefined
    await act(async () => {
      previewPromise = harness?.controller.preview({
        requestId: 3,
        source: '#align(center, diagram({}))',
        incompatibilities: []
      })
      await Promise.resolve()
    })
    expect(harness?.controller.toolState.stage).toBe('compiling')

    act(() => harness?.controller.insert())
    expect(readSource()).toBe('AB')

    await act(async () => {
      deferred.resolve([{
        pageIndex: 0,
        pageSize: { width: 100, height: 100 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
      }])
      await previewPromise
    })
    expect(readSource()).toContain('@preview/fletcher:0.5.8')
    expect(harness?.controller.isOpen).toBe(false)
  })
})

async function renderHarness(
  initialState: EditorState,
  api: TylinaApi['documentIntelligence']
): Promise<void> {
  runtime = new EditorSourceRuntime({ workspace: initialState.workspace })
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)

  function Harness(): null {
    const [state, setState] = useState(initialState)
    const stateRef = useRef(state)
    stateRef.current = state
    const controller = useQuiverController({
      showApi: undefined,
      documentIntelligence: api,
      hasActiveSourceLens: false,
      editorStateRef: stateRef,
      setEditorState: setState,
      sourceRepository: () => runtime!.repository,
      restorePreambleFocus: () => undefined
    })
    harness = { controller, state }
    return null
  }

  await act(async () => root?.render(<Harness />))
}

function createCaretState(source: string, offset: number): EditorState {
  const initial = createInitialEditorState(source)
  return applySelectedSourceRange(initial, createSourceRangeForSelection({
    source,
    mainFilePath: initial.workspace.mainFilePath,
    selection: { start: offset, end: offset }
  })!)
}

function createApi({
  prepareSourceEdit = async (request: { replacement: string }) => ({
    replacement: request.replacement
  }),
  compileToSvgPages = vi.fn(async () => [{
    pageIndex: 0,
    pageSize: { width: 100, height: 100 },
    svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
  }])
}: {
  prepareSourceEdit?: (request: { replacement: string }) => Promise<{ replacement: string }>
  compileToSvgPages?: TylinaApi['documentIntelligence']['compileToSvgPages']
} = {}): TylinaApi['documentIntelligence'] {
  return {
    prepareSourceEdit,
    compileToSvgPages,
    renderedSelectionBoxesForSourceRange: vi.fn(async () => [{
      pageIndex: 0,
      x: 0,
      y: 0,
      width: 10,
      height: 10
    }])
  } as unknown as TylinaApi['documentIntelligence']
}

function readSource(): string | undefined {
  const snapshot = runtime?.repository.getSnapshot()
  return snapshot?.files.get(requireMainFile(snapshot))?.text.getText()
}

function createDeferred<T>(): {
  promise: Promise<T>
  resolve(value: T): void
} {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((complete) => {
    resolve = complete
  })
  return { promise, resolve }
}
