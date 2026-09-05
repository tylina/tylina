// @vitest-environment happy-dom

import { act, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  activateSourceEditingSurface,
  applyRenderedSvgPages,
  applySelectedRenderedSelectionBoxes,
  applySelectedSourceRange,
  createInitialEditorState,
  createSourceRangeForSelection,
  setEditorMode,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'
import { EditorSourceRuntime } from '../../../../../packages/editor/src/editor/source-repository/editor-source-runtime'
import { initializeTylinaMonacoServices } from '../../../../../packages/editor/src/editor/source-repository/monaco-workspace-edit-bridge'
import { registerMonacoCommandTarget } from '../../../../../packages/editor/src/source-editor/monaco/active-editor-command'
import { useTableEditorController } from '../../../../../packages/editor/src/table-editor/use-table-editor-controller'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement | null = null
let root: ReturnType<typeof createRoot> | null = null
let runtime: EditorSourceRuntime | null = null
let harness: {
  controller: ReturnType<typeof useTableEditorController>
  state: EditorState
  setState: Dispatch<SetStateAction<EditorState>>
  setSelectionInspectionSuspended: Dispatch<SetStateAction<boolean>>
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
  test('exposes a contextual action only for a provider-confirmed existing table', async () => {
    const source = '#table(columns: 1, [Cell])'
    const initial = createRenderedSelectionState(source, 0, source.length)
    const api = createApi({
      inspectTable: vi.fn(async () => ({
        model: {
          columns: 1, rows: [['Cell']], headerRows: 0, preset: 'plain' as const,
          figure: false, caption: 'Table caption'
        },
        existing: true,
        editable: true,
        structureEditable: true,
        captionEditable: true
      }))
    })
    await renderHarness(initial, api)
    await act(async () => { await Promise.resolve() })

    expect(harness?.controller.selectedTableInspection).toEqual(
      expect.objectContaining({ existing: true, editable: true })
    )
  })

  test('keeps the filesystem tree out of automatic structure inspection', async () => {
    const source = '#table(columns: 1, [Cell])'
    const base = createRenderedSelectionState(source, 0, source.length)
    const filePath = base.workspace.mainFilePath
    const initial = {
      ...base,
      workspace: {
        ...base.workspace,
        rootAccess: 'filesystem' as const,
        filePaths: [filePath, '/project/assets/disk-only.png'],
        resources: {
          '/project/assets/disk-only.png': {
            path: '/project/assets/disk-only.png',
            kind: 'image' as const
          }
        }
      }
    }
    const inspectTable = vi.fn(async (
      _request: Parameters<TylinaApi['documentIntelligence']['inspectTable']>[0]
    ) => ({
      model: {
        columns: 1, rows: [['Cell']], headerRows: 0, preset: 'plain' as const,
        figure: false, caption: 'Table caption'
      },
      existing: true,
      editable: true,
      structureEditable: true,
      captionEditable: true
    }))
    await renderHarness(initial, createApi({ inspectTable }))
    await act(async () => { await Promise.resolve() })

    const request = inspectTable.mock.calls[0]?.[0]
    expect(request?.workspace.resources).toEqual({})
    expect(request?.workspace).not.toHaveProperty('filePaths')
  })

  test('waits until drag selection settles before inspecting a selected table', async () => {
    const source = '#table(columns: 1, [Cell])'
    const initial = createRenderedSelectionState(source, 0, source.length)
    const inspectTable = vi.fn(async () => ({
      model: {
        columns: 1, rows: [['Cell']], headerRows: 0, preset: 'plain' as const,
        figure: false, caption: 'Table caption'
      },
      existing: true,
      editable: true,
      structureEditable: true,
      captionEditable: true
    }))
    await renderHarness(initial, createApi({ inspectTable }), true)
    await act(async () => { await Promise.resolve() })

    expect(inspectTable).not.toHaveBeenCalled()

    await act(async () => {
      harness?.setSelectionInspectionSuspended(false)
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(inspectTable).toHaveBeenCalledTimes(1)
  })

  test('promotes a cell text selection to the provider-confirmed table before opening', async () => {
    const source = '#table(columns: 1, [Cell])'
    const cellStart = source.indexOf('Cell')
    const tableRange = createSourceRangeForSelection({
      source,
      mainFilePath: createInitialEditorState(source).workspace.mainFilePath,
      selection: { start: 0, end: source.length }
    })!
    const inspectTable = vi.fn(async () => ({
      model: {
        columns: 1, rows: [['Cell']], headerRows: 0, preset: 'plain' as const,
        figure: false, caption: 'Table caption'
      },
      existing: true,
      editable: true,
      structureEditable: true,
      captionEditable: true,
      range: tableRange
    }))
    const initial = createRenderedSelectionState(source, cellStart, cellStart + 2)
    await renderHarness(initial, createApi({ inspectTable }))
    await act(async () => { await Promise.resolve() })

    act(() => harness?.controller.openSelectedTable())
    await act(async () => { await Promise.resolve() })

    expect(harness?.state.selectedSourceRange).toEqual(tableRange)
    expect(inspectTable).toHaveBeenLastCalledWith(expect.objectContaining({
      startOffset: 0,
      endOffset: source.length
    }))
  })

  test('ignores a table inspection that resolves after the selection changes', async () => {
    const source = '#table(columns: 1, [Cell]) After'
    const pending = deferred<Awaited<ReturnType<TylinaApi['documentIntelligence']['inspectTable']>>>()
    const inspectTable = vi.fn()
      .mockImplementationOnce(() => pending.promise)
      .mockResolvedValueOnce({
        model: {
          columns: 3, rows: [[], [], []], headerRows: 1, preset: 'header',
          figure: false, caption: 'Table caption'
        },
        existing: false,
        editable: true,
        structureEditable: true,
        captionEditable: true
      })
    const initial = createRenderedSelectionState(source, 0, source.indexOf(' After'))
    await renderHarness(initial, createApi({ inspectTable }))

    await act(async () => {
      harness?.setState(createRenderedSelectionState(source, source.indexOf('After'), source.length))
      await Promise.resolve()
    })
    await act(async () => {
      pending.resolve({
        model: {
          columns: 1, rows: [['Cell']], headerRows: 0, preset: 'plain',
          figure: false, caption: 'Table caption'
        },
        existing: true,
        editable: true,
        structureEditable: true,
        captionEditable: true
      })
      await Promise.resolve()
    })

    expect(harness?.controller.selectedTableInspection).toBeNull()
  })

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
    act(() => {
      harness?.controller.updateCell(1, 0, 'Alpha')
      harness?.controller.setFigure(true)
      harness?.controller.setCaption('Experiment results')
    })
    await act(async () => vi.advanceTimersByTimeAsync(180))

    expect(api.prepareTableEdit).toHaveBeenLastCalledWith(expect.objectContaining({
      filePath: initial.workspace.mainFilePath,
      startOffset: 7,
      endOffset: 7,
      model: expect.objectContaining({
        rows: expect.arrayContaining([expect.arrayContaining(['Alpha'])]),
        figure: true,
        caption: 'Experiment results'
      })
    }))
    expect(harness?.controller.toolState.stage).toBe('ready')

    act(() => harness?.controller.insert())
    expect(readSource()).toContain('#figure(')
    expect(readSource()).toContain('[Alpha]')
    expect(readSource()).toContain('Experiment results')
    await act(async () => { await runtime?.repository.undo(initial.workspace.mainFilePath) })
    expect(readSource()).toBe('Before\n')
  })

  test('edits around the active cell and accepts rectangular spreadsheet paste', async () => {
    const initial = createCaretState('', 0)
    await renderHarness(initial, createApi())

    act(() => harness?.controller.open())
    await act(async () => { await Promise.resolve() })
    act(() => {
      harness?.controller.addRow(1)
      harness?.controller.addColumn(1)
      harness?.controller.pasteCells(1, 1, 'A\tB\nC\tD')
    })

    expect(harness?.controller.model.columns).toBe(4)
    expect(harness?.controller.model.rows).toHaveLength(4)
    expect(harness?.controller.model.rows.slice(1, 3).map((row) => row.slice(1, 3)))
      .toEqual([['A', 'B'], ['C', 'D']])

    act(() => harness?.controller.clearCells({
      startRow: 1,
      endRow: 2,
      startColumn: 1,
      endColumn: 2
    }))
    expect(harness?.controller.model.rows.slice(1, 3).map((row) => row.slice(1, 3)))
      .toEqual([['', ''], ['', '']])
    act(() => harness?.controller.undo())
    expect(harness?.controller.model.rows.slice(1, 3).map((row) => row.slice(1, 3)))
      .toEqual([['A', 'B'], ['C', 'D']])
  })

  test('lets provider-confirmed custom source tables expand from spreadsheet paste', async () => {
    const initial = createCaretState('', 0)
    const api = createApi({
      inspectTable: vi.fn(async () => ({
        model: {
          columns: 2,
          rows: [['Name', 'Value'], ['Alpha', '1']],
          columnTrackOrigins: [0, 1],
          headerRows: 0,
          preset: 'custom' as const,
          figure: false,
          caption: ''
        },
        existing: true,
        editable: true,
        structureEditable: true,
        captionEditable: true
      }))
    })
    await renderHarness(initial, api)

    act(() => harness?.controller.open())
    await act(async () => { await Promise.resolve() })
    act(() => harness?.controller.pasteCells(1, 1, '10\tReady\n20\tDone'))

    expect(harness?.controller.model.preset).toBe('custom')
    expect(harness?.controller.model.columns).toBe(3)
    expect(harness?.controller.model.columnTrackOrigins).toEqual([0, 1, null])
    expect(harness?.controller.model.rows).toEqual([
      ['Name', 'Value', ''],
      ['Alpha', '10', 'Ready'],
      ['', '20', 'Done']
    ])
  })

  test('keeps undo and redo local to the table draft and groups continuous typing', async () => {
    vi.useFakeTimers()
    const initial = createCaretState('Before\n', 7)
    await renderHarness(initial, createApi())

    act(() => harness?.controller.open())
    await act(async () => { await Promise.resolve() })
    act(() => harness?.controller.updateCell(1, 0, 'A'))
    act(() => harness?.controller.updateCell(1, 0, 'Alpha'))

    expect(harness?.controller.canUndo).toBe(true)
    expect(harness?.controller.canRedo).toBe(false)
    act(() => harness?.controller.undo())
    expect(harness?.controller.model.rows[1][0]).toBe('')
    expect(harness?.controller.canRedo).toBe(true)
    expect(readSource()).toBe('Before\n')

    act(() => harness?.controller.redo())
    expect(harness?.controller.model.rows[1][0]).toBe('Alpha')
    expect(readSource()).toBe('Before\n')

    act(() => {
      harness?.controller.setCompositionActive(true)
      harness?.controller.undo()
    })
    expect(harness?.controller.model.rows[1][0]).toBe('Alpha')
    act(() => {
      harness?.controller.setCompositionActive(false)
      harness?.controller.undo()
    })
    expect(harness?.controller.model.rows[1][0]).toBe('')
  })

  test('loads a provider-confirmed existing table and replaces its semantic range', async () => {
    vi.useFakeTimers()
    const source = 'Before #table(columns: 1, [Old]) After'
    const tableStart = source.indexOf('#table')
    const tableEnd = source.indexOf(' After')
    const initial = createCaretState(source, tableStart + 3)
    const api = createApi({
      inspectTable: vi.fn(async () => ({
        model: {
          columns: 1, rows: [['Old']], headerRows: 0, preset: 'plain' as const,
          figure: false, caption: 'Table caption'
        },
        existing: true,
        editable: true,
        structureEditable: true,
        captionEditable: true,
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
  api: TylinaApi['documentIntelligence'],
  initiallySuspendSelectionInspection = false
): Promise<void> {
  runtime = new EditorSourceRuntime({ workspace: initialState.workspace })
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)

  function Harness(): null {
    const [state, setState] = useState(initialState)
    const [
      selectionInspectionSuspended,
      setSelectionInspectionSuspended
    ] = useState(initiallySuspendSelectionInspection)
    const stateRef = useRef(state)
    stateRef.current = state
    const controller = useTableEditorController({
      showApi: undefined,
      documentIntelligence: api,
      editorState: state,
      hasActiveSourceLens: false,
      editorStateRef: stateRef,
      setEditorState: setState,
      sourceRepository: () => runtime!.repository,
      restorePreambleFocus: () => undefined,
      selectionInspectionSuspended
    })
    harness = { controller, state, setState, setSelectionInspectionSuspended }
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

function createRenderedSelectionState(source: string, start: number, end: number): EditorState {
  const rendered = applyRenderedSvgPages(createInitialEditorState(source), [{
    pageIndex: 0,
    pageSize: { width: 100, height: 100 },
    svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
  }])
  const range = createSourceRangeForSelection({
    source,
    mainFilePath: rendered.workspace.mainFilePath,
    selection: { start, end }
  })!
  return applySelectedRenderedSelectionBoxes(
    applySelectedSourceRange(rendered, range),
    [{ pageIndex: 0, x: 10, y: 10, width: 40, height: 10 }]
  )
}

function deferred<T>(): {
  promise: Promise<T>
  resolve(value: T): void
} {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((accept) => { resolve = accept })
  return { promise, resolve }
}

function createApi(overrides: Partial<TylinaApi['documentIntelligence']> = {}): TylinaApi['documentIntelligence'] {
  return {
    inspectTable: vi.fn(async () => ({
      model: {
        columns: 3,
        rows: [['Column 1', 'Column 2', 'Column 3'], ['', '', ''], ['', '', '']],
        headerRows: 1,
        preset: 'header' as const,
        figure: false,
        caption: 'Table caption'
      },
      existing: false,
      editable: true,
      structureEditable: true,
      captionEditable: true
    })),
    prepareTableEdit: vi.fn(async ({ model }) => {
      const cells = model.rows.flat().map((cell: string) => `  [${cell}],`).join('\n')
      const table = `table(\n  columns: ${model.columns},\n${cells}\n)`
      return {
        replacement: model.figure
          ? `#figure(\n  ${table},\n  caption: [${model.caption}],\n)`
          : `#${table}`
      }
    }),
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
