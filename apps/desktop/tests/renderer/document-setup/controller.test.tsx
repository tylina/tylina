// @vitest-environment happy-dom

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
import { useDocumentSetupController } from '../../../../../packages/editor/src/document-setup/use-document-setup-controller'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement | null = null
let root: ReturnType<typeof createRoot> | null = null
let runtime: EditorSourceRuntime | null = null
let harness: {
  controller: ReturnType<typeof useDocumentSetupController>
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

describe('Document setup controller', () => {
  test('previews at the provider-owned prefix boundary and applies one undoable edit', async () => {
    vi.useFakeTimers()
    const source = '#import "lib.typ": *\n\n= Heading\nBody'
    const prefixEnd = source.indexOf('= Heading')
    const initial = createCaretState(source, source.length)
    const api = createApi(prefixEnd)
    await renderHarness(initial, api)

    act(() => harness?.controller.open())
    await act(async () => vi.advanceTimersByTimeAsync(180))

    expect(api.prepareDocumentSetup).toHaveBeenCalledWith(expect.objectContaining({
      filePath: initial.workspace.mainFilePath,
      model: expect.objectContaining({ paper: 'a4', includePage: true })
    }))
    expect(harness?.controller.toolState.stage).toBe('ready')

    act(() => harness?.controller.applyPaper('presentation16x9'))
    await act(async () => vi.advanceTimersByTimeAsync(180))
    expect(api.prepareDocumentSetup).toHaveBeenLastCalledWith(expect.objectContaining({
      model: expect.objectContaining({
        paper: 'presentation16x9',
        landscape: true,
        marginHorizontalMm: 12,
        fontSizePt: 22
      })
    }))

    act(() => harness?.controller.insert())
    expect(readSource()).toBe(
      source.slice(0, prefixEnd) + '#set page(paper: "presentation-16-9")\n\n' + source.slice(prefixEnd)
    )
    await act(async () => { await runtime?.repository.undo(initial.workspace.mainFilePath) })
    expect(readSource()).toBe(source)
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
    const controller = useDocumentSetupController({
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

function createApi(prefixEnd: number): TylinaApi['documentIntelligence'] {
  return {
    prepareDocumentSetup: vi.fn(async ({ model }) => ({
      replacement: `#set page(paper: "${model.paper === 'presentation16x9' ? 'presentation-16-9' : model.paper}")\n\n`,
      replaceStartOffset: prefixEnd,
      replaceEndOffset: prefixEnd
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
