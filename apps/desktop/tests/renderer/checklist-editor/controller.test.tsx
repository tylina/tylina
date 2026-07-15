// @vitest-environment happy-dom

import { act, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'
import type { ChecklistItem } from '@tylina/document-intelligence'

import type { TylinaApi } from '../../../src/shared/document-intelligence'
import {
  applySelectedSourceRange,
  createInitialEditorState,
  createSourceRangeForSelection,
  type EditorState
} from '../../../src/renderer/src/editor/state'
import { EditorSourceRuntime } from '../../../src/renderer/src/editor/source-repository/editor-source-runtime'
import { initializeTylinaMonacoServices } from '../../../src/renderer/src/editor/source-repository/monaco-workspace-edit-bridge'
import { useChecklistEditorController } from '../../../src/renderer/src/checklist-editor/use-checklist-editor-controller'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement | null = null
let root: ReturnType<typeof createRoot> | null = null
let runtime: EditorSourceRuntime | null = null
let harness: { controller: ReturnType<typeof useChecklistEditorController> } | null = null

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

describe('Checklist editor controller', () => {
  test('previews edits and inserts the checklist as one undoable transaction', async () => {
    vi.useFakeTimers()
    const initial = createCaretState('Before\n', 7)
    const api = createApi()
    await renderHarness(initial, api)

    act(() => harness?.controller.open())
    act(() => {
      harness?.controller.updateItem(0, { text: 'Ship safely', status: 'inProgress' })
      harness?.controller.addItem()
      harness?.controller.setLight(true)
    })
    await act(async () => vi.advanceTimersByTimeAsync(240))

    expect(api.prepareChecklistInsertion).toHaveBeenLastCalledWith(expect.objectContaining({
      filePath: initial.workspace.mainFilePath,
      startOffset: 7,
      endOffset: 7,
      model: expect.objectContaining({ light: true })
    }))
    expect(harness?.controller.model.items[0]).toEqual({
      status: 'inProgress',
      text: 'Ship safely'
    })
    expect(harness?.controller.toolState.stage).toBe('ready')

    act(() => harness?.controller.insert())
    expect(readSource()).toContain('@preview/cheq:0.3.0')
    expect(readSource()).toContain('- [/] #text("Ship safely")')
    await act(async () => { await runtime?.repository.undo(initial.workspace.mainFilePath) })
    expect(readSource()).toBe('Before\n')
  })

  test('routes insertion through the active Source selection', async () => {
    vi.useFakeTimers()
    const initial = {
      ...createCaretState('Before\n', 7),
      activeEditingSurface: 'source' as const
    }
    const api = createApi()
    await renderHarness(initial, api)

    act(() => {
      harness?.controller.recordSourceSelection(initial.workspace.mainFilePath, {
        start: 7,
        end: 7
      })
      harness?.controller.open()
    })
    await act(async () => vi.advanceTimersByTimeAsync(240))
    act(() => harness?.controller.insert())

    expect(harness?.controller.sourceInsertionRequest).toMatchObject({
      owner: 'checklist-editor',
      text: expect.stringContaining('@preview/cheq:0.3.0'),
      selection: { start: 7, end: 7 }
    })
    expect(readSource()).toBe('Before\n')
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
    harness = {
      controller: useChecklistEditorController({
        showApi: undefined,
        documentIntelligence: api,
        hasActiveSourceLens: false,
        editorStateRef: stateRef,
        setEditorState: setState,
        sourceRepository: () => runtime!.repository,
        restorePrefixFocus: () => undefined
      })
    }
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

function createApi(): TylinaApi['documentIntelligence'] {
  return {
    prepareChecklistInsertion: vi.fn(async ({ model }) => ({
      replacement: `#{\n  import "@preview/cheq:0.3.0": checklist\n  show: checklist\n  [\n${model.items.map((item: ChecklistItem) => `    - [${item.status === 'inProgress' ? '/' : ' '}] #text("${item.text}")`).join('\n')}\n  ]\n}`
    })),
    compileToSvgPages: vi.fn(async () => [{
      pageIndex: 0,
      pageSize: { width: 100, height: 100 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
    }]),
    renderedSelectionBoxesForSourceRange: vi.fn(async () => [{
      pageIndex: 0, x: 0, y: 0, width: 10, height: 10
    }])
  } as unknown as TylinaApi['documentIntelligence']
}

function readSource(): string {
  return runtime!.repository.getSnapshot().files.values().next().value!.text.getText()
}
