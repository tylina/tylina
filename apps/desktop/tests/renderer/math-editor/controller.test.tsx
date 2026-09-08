// @vitest-environment happy-dom
import { requireMainFile } from '../helpers/main-file'
import { act, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  activatePreambleEditingSurface,
  applySelectedSourceRange,
  createInitialEditorState,
  createSourceRangeForSelection,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'
import { EditorSourceRuntime } from '../../../../../packages/editor/src/editor/source-repository/editor-source-runtime'
import { initializeTylinaMonacoServices } from '../../../../../packages/editor/src/editor/source-repository/monaco-workspace-edit-bridge'
import { useMathEditorController } from '../../../../../packages/editor/src/math-editor/use-math-editor-controller'
import { registerMonacoCommandTarget } from '../../../../../packages/editor/src/source-editor/monaco/active-editor-command'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let container: HTMLDivElement | null = null
let root: ReturnType<typeof createRoot> | null = null
let runtime: EditorSourceRuntime | null = null
let harness: {
  controller: ReturnType<typeof useMathEditorController>
  state: EditorState
} | null = null

beforeAll(() => initializeTylinaMonacoServices())

afterEach(() => {
  vi.useRealTimers()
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

describe('Math editor controller', () => {
  test('previews through the selected provider mode and inserts one undoable source edit', async () => {
    vi.useFakeTimers()
    const initial = createCaretState('A😀B', 3)
    const prepareMathInsertion = vi.fn(async () => ({ replacement: '#mi(`x^2`)' }))
    await renderHarness(initial, createApi({ prepareMathInsertion }))

    act(() => harness?.controller.open())
    act(() => harness?.controller.setLatex('x^2'))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(220)
    })

    expect(prepareMathInsertion).toHaveBeenCalledWith(expect.objectContaining({
      filePath: initial.workspace.mainFilePath,
      startOffset: 3,
      endOffset: 3,
      latex: 'x^2',
      placement: 'inline',
      mathConversionMode: 'mitex'
    }))
    expect(harness?.controller.toolState.stage).toBe('ready')

    act(() => harness?.controller.insert())
    expect(readSource()).toBe('A😀#mi(`x^2`)B')
    expect(harness?.controller.isOpen).toBe(false)

    await act(async () => {
      await runtime?.repository.undo(initial.workspace.mainFilePath)
    })
    expect(readSource()).toBe('A😀B')
  })

  test('discards an older compilation when the formula changes during preview', async () => {
    vi.useFakeTimers()
    const initial = createCaretState('AB', 1)
    const deferred = createDeferred<Array<{
      pageIndex: number
      pageSize: { width: number; height: number }
      svg: string
    }>>()
    const api = createApi({
      compileToSvgPages: vi
        .fn()
        .mockImplementationOnce(() => deferred.promise)
        .mockResolvedValueOnce([svgPage('new')])
    })
    await renderHarness(initial, api)

    act(() => harness?.controller.open())
    act(() => harness?.controller.setLatex('old'))
    await act(async () => vi.advanceTimersByTimeAsync(220))
    expect(harness?.controller.toolState.stage).toBe('compiling')

    act(() => harness?.controller.setLatex('new'))
    await act(async () => vi.advanceTimersByTimeAsync(220))
    expect(harness?.controller.toolState.pages[0]?.svg).toContain('new')

    await act(async () => deferred.resolve([svgPage('old')]))
    expect(harness?.controller.toolState.pages[0]?.svg).toContain('new')
    expect(harness?.controller.toolState.draft?.replacement).toContain('new')
  })

  test('retains the last successful page while recompiling a blank-document preview', async () => {
    vi.useFakeTimers()
    const initial = createCaretState('Before  After', 7)
    const deferred = createDeferred<Array<{
      pageIndex: number
      pageSize: { width: number; height: number }
      svg: string
    }>>()
    const compileToSvgPages = vi
      .fn()
      .mockResolvedValueOnce([svgPage('previous')])
      .mockImplementationOnce(() => deferred.promise)
    await renderHarness(initial, createApi({ compileToSvgPages }))

    act(() => harness?.controller.open())
    act(() => harness?.controller.setLatex('x'))
    await act(async () => vi.advanceTimersByTimeAsync(220))
    expect(harness?.controller.toolState.stage).toBe('ready')
    expect(harness?.controller.toolState.pages[0]?.svg).toContain('previous')

    act(() => harness?.controller.setPreviewOnBlankDocument(true))
    await act(async () => vi.advanceTimersByTimeAsync(220))
    expect(harness?.controller.toolState.stage).toBe('compiling')
    expect(harness?.controller.toolState.pages[0]?.svg).toContain('previous')
    expect(compileToSvgPages).toHaveBeenLastCalledWith({
      workspace: expect.objectContaining({
        files: expect.objectContaining({
          [initial.workspace.mainFilePath]: expect.objectContaining({
            contents: '#mi(`x`)'
          })
        })
      })
    })

    await act(async () => deferred.resolve([svgPage('next')]))
    expect(harness?.controller.toolState.stage).toBe('ready')
    expect(harness?.controller.toolState.pages[0]?.svg).toContain('next')
  })

  test('queues insertion until the current formula draft compiles successfully', async () => {
    vi.useFakeTimers()
    const initial = createCaretState('AB', 1)
    const deferred = createDeferred<Array<{
      pageIndex: number
      pageSize: { width: number; height: number }
      svg: string
    }>>()
    await renderHarness(initial, createApi({
      compileToSvgPages: vi.fn(() => deferred.promise)
    }))

    act(() => harness?.controller.open())
    act(() => harness?.controller.setLatex('x'))
    await act(async () => vi.advanceTimersByTimeAsync(220))
    expect(harness?.controller.toolState.stage).toBe('compiling')

    act(() => harness?.controller.insert())
    expect(readSource()).toBe('AB')

    await act(async () => deferred.resolve([svgPage('formula')]))
    expect(readSource()).toBe('A#mi(`x`)B')
    expect(harness?.controller.isOpen).toBe(false)
  })

  test('inserts into the Preamble draft without touching canonical history', async () => {
    vi.useFakeTimers()
    const initial = activatePreambleEditingSurface(createCaretState('AB', 1))
    const preamble = registerEditablePreamble(
      initial.workspace.mainFilePath,
      'AB',
      { start: 1, end: 1 }
    )
    await renderHarness(initial, createApi())

    act(() => harness?.controller.open())
    act(() => harness?.controller.setLatex('x'))
    await act(async () => vi.advanceTimersByTimeAsync(220))
    act(() => harness?.controller.insert())

    expect(preamble.getSource()).toBe('A#mi(`x`)B')
    expect(readSource()).toBe('AB')
    expect(runtime?.repository.getSnapshot().revision).toBe(initial.workspace.sourceRevision)
    preamble.dispose()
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
    const controller = useMathEditorController({
      showApi: undefined,
      documentIntelligence: api,
      mathConversionMode: 'mitex',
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
  prepareMathInsertion = async (request: { latex: string }) => ({
    replacement: `#mi(\`${request.latex}\`)`
  }),
  compileToSvgPages = vi.fn(async () => [svgPage('formula')])
}: {
  prepareMathInsertion?: (request: { latex: string }) => Promise<{ replacement: string }>
  compileToSvgPages?: TylinaApi['documentIntelligence']['compileToSvgPages']
} = {}): TylinaApi['documentIntelligence'] {
  return {
    prepareMathInsertion,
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

function svgPage(label: string) {
  return {
    pageIndex: 0,
    pageSize: { width: 100, height: 100 },
    svg: `<svg xmlns="http://www.w3.org/2000/svg"><text>${label}</text></svg>`
  }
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

function readSource(): string | undefined {
  const snapshot = runtime?.repository.getSnapshot()
  return snapshot?.files.get(requireMainFile(snapshot))?.text.getText()
}

function registerEditablePreamble(
  filePath: string,
  initialSource: string,
  initialSelection: { start: number; end: number }
): { getSource(): string; dispose(): void } {
  let source = initialSource
  let selection = initialSelection
  const target = registerMonacoCommandTarget({
    focus: () => undefined,
    getAction: () => null,
    getModel: () => ({
      getValue: () => source,
      getOffsetAt: (position: { column: number }) => position.column - 1,
      getPositionAt: (offset: number) => ({ lineNumber: 1, column: offset + 1 })
    }),
    getSelection: () => ({
      getStartPosition: () => ({ lineNumber: 1, column: selection.start + 1 }),
      getEndPosition: () => ({ lineNumber: 1, column: selection.end + 1 })
    }),
    pushUndoStop: () => true,
    executeEdits: (_owner, edits) => {
      for (const edit of [...edits].sort(
        (left, right) => right.range.startColumn - left.range.startColumn
      )) {
        const start = edit.range.startColumn - 1
        const end = edit.range.endColumn - 1
        source = source.slice(0, start) + edit.text + source.slice(end)
      }
      return true
    },
    setSelection: (next) => {
      selection = {
        start: next.startColumn - 1,
        end: next.endColumn - 1
      }
    }
  }, {
    surface: 'preamble',
    getFilePath: () => filePath
  })
  target.activate()
  return {
    getSource: () => source,
    dispose: target.dispose
  }
}
