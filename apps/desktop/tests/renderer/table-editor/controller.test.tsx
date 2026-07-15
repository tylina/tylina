// @vitest-environment happy-dom

import { act, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import type { TylinaApi } from '../../../src/shared/document-intelligence'
import {
  activateSourceEditingSurface,
  applySelectedSourceRange,
  createInitialEditorState,
  createSourceRangeForSelection,
  setEditorMode,
  type EditorState
} from '../../../src/renderer/src/editor/state'
import { EditorSourceRuntime } from '../../../src/renderer/src/editor/source-repository/editor-source-runtime'
import { initializeTylinaMonacoServices } from '../../../src/renderer/src/editor/source-repository/monaco-workspace-edit-bridge'
import { registerMonacoCommandTarget } from '../../../src/renderer/src/source-editor/monaco/active-editor-command'
import { useTableEditorController } from '../../../src/renderer/src/table-editor/use-table-editor-controller'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement | null = null
let root: ReturnType<typeof createRoot> | null = null
let runtime: EditorSourceRuntime | null = null
let harness: {
  controller: ReturnType<typeof useTableEditorController>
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

describe('Table editor controller', () => {
  test('reads the live Monaco caret when the initial source selection was not emitted', async () => {
    const source = 'Before\n'
    const initial = activateSourceEditingSurface(setEditorMode(
      createInitialEditorState(source),
      'split'
    ))
    const model = monaco.editor.createModel(source, 'typst')
    const selection = new monaco.Selection(1, 4, 1, 4)
    const target = registerMonacoCommandTarget({
      focus: () => undefined,
      getAction: () => null,
      getModel: () => model,
      getSelection: () => selection
    }, {
      surface: 'source',
      getFilePath: () => initial.workspace.mainFilePath
    })
    target.activate()
    const api = createApi()
    await renderHarness(initial, api)

    act(() => harness?.controller.open())
    await act(async () => { await Promise.resolve() })

    expect(api.inspectTable).toHaveBeenCalledWith(expect.objectContaining({
      filePath: initial.workspace.mainFilePath,
      startOffset: 3,
      endOffset: 3
    }))
    target.dispose()
  })

  test('previews a new table and inserts it as one undoable workspace edit', async () => {
    vi.useFakeTimers()
    const initial = createCaretState('Before\n', 7)
    const api = createApi()
    await renderHarness(initial, api)

    act(() => harness?.controller.open())
    await act(async () => { await Promise.resolve() })
    expect(harness?.controller.inspectionState.stage).toBe('ready')
    act(() => harness?.controller.updateCell(1, 0, 'Alpha'))
    await act(async () => vi.advanceTimersByTimeAsync(180))

    expect(api.prepareTableEdit).toHaveBeenLastCalledWith(expect.objectContaining({
      filePath: initial.workspace.mainFilePath,
      startOffset: 7,
      endOffset: 7,
      model: expect.objectContaining({ rows: expect.arrayContaining([expect.arrayContaining(['Alpha'])]) })
    }))
    expect(harness?.controller.toolState.stage).toBe('ready')

    act(() => harness?.controller.insert())
    expect(readSource()).toContain('#table(')
    expect(readSource()).toContain('[Alpha]')
    await act(async () => { await runtime?.repository.undo(initial.workspace.mainFilePath) })
    expect(readSource()).toBe('Before\n')
  })

  test('loads a provider-confirmed existing table and replaces its semantic range', async () => {
    vi.useFakeTimers()
    const source = 'Before #table(columns: 1, [Old]) After'
    const tableStart = source.indexOf('#table')
    const tableEnd = source.indexOf(' After')
    const initial = createCaretState(source, tableStart + 3)
    const api = createApi({
      inspectTable: vi.fn(async () => ({
        model: { columns: 1, rows: [['Old']], headerRows: 0, preset: 'plain' as const },
        existing: true,
        editable: true,
        range: createSourceRangeForSelection({
          source,
          mainFilePath: initial.workspace.mainFilePath,
          selection: { start: tableStart, end: tableEnd }
        })!
      })),
      prepareTableEdit: vi.fn(async ({ model }) => ({
        replacement: `#table(columns: 1, [${model.rows[0][0]}])`,
        replaceStartOffset: tableStart,
        replaceEndOffset: tableEnd
      }))
    })
    await renderHarness(initial, api)

    act(() => harness?.controller.open())
    await act(async () => { await Promise.resolve() })
    expect(harness?.controller.model.rows).toEqual([['Old']])
    act(() => harness?.controller.updateCell(0, 0, 'New'))
    await act(async () => vi.advanceTimersByTimeAsync(180))
    act(() => harness?.controller.insert())

    expect(readSource()).toBe('Before #table(columns: 1, [New]) After')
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
    const controller = useTableEditorController({
      showApi: undefined,
      documentIntelligence: api,
      hasActiveSourceLens: false,
      editorStateRef: stateRef,
      setEditorState: setState,
      sourceRepository: () => runtime!.repository,
      restorePrefixFocus: () => undefined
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

function createApi(overrides: Partial<TylinaApi['documentIntelligence']> = {}): TylinaApi['documentIntelligence'] {
  return {
    inspectTable: vi.fn(async () => ({
      model: {
        columns: 3,
        rows: [['Column 1', 'Column 2', 'Column 3'], ['', '', ''], ['', '', '']],
        headerRows: 1,
        preset: 'header' as const
      },
      existing: false,
      editable: true
    })),
    prepareTableEdit: vi.fn(async ({ model }) => ({
      replacement: `#table(\n  columns: ${model.columns},\n${model.rows.flat().map((cell: string) => `  [${cell}],`).join('\n')}\n)`
    })),
    compileToSvgPages: vi.fn(async () => [{
      pageIndex: 0,
      pageSize: { width: 100, height: 100 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
    }]),
    renderedSelectionBoxesForSourceRange: vi.fn(async () => [{
      pageIndex: 0, x: 0, y: 0, width: 10, height: 10
    }]),
    ...overrides
  } as unknown as TylinaApi['documentIntelligence']
}

function readSource(): string {
  return runtime!.repository.getSnapshot().files.values().next().value!.text.getText()
}
