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
import { useMermaidEditorController } from '../../../../../packages/editor/src/mermaid-editor/use-mermaid-editor-controller'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement | null = null
let root: ReturnType<typeof createRoot> | null = null
let runtime: EditorSourceRuntime | null = null
let harness: {
  controller: ReturnType<typeof useMermaidEditorController>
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

describe('Mermaid editor controller', () => {
  test('previews a new diagram and inserts it as one undoable source edit', async () => {
    vi.useFakeTimers()
    const initial = createCaretState('Before\n', 7)
    const api = createApi()
    await renderHarness(initial, api)

    act(() => harness?.controller.open())
    await act(async () => { await Promise.resolve() })
    expect(harness?.controller.inspectionState.stage).toBe('ready')

    act(() => harness?.controller.setSource('sequenceDiagram\n  A->>B: Hello'))
    await act(async () => vi.advanceTimersByTimeAsync(260))

    expect(api.prepareMermaidEdit).toHaveBeenLastCalledWith(expect.objectContaining({
      filePath: initial.workspace.mainFilePath,
      startOffset: 7,
      endOffset: 7,
      model: { source: 'sequenceDiagram\n  A->>B: Hello' }
    }))
    expect(harness?.controller.toolState.stage).toBe('ready')

    act(() => harness?.controller.insert())
    expect(readSource()).toContain('```mermaid\nsequenceDiagram')
    await act(async () => { await runtime?.repository.undo(initial.workspace.mainFilePath) })
    expect(readSource()).toBe('Before\n')
  })

  test('reopens a provider-confirmed raw block and replaces only its exact range', async () => {
    vi.useFakeTimers()
    const source = '#show raw.where(lang: "mermaid"): it => rect[Diagram]\n```mermaid\nflowchart TD\n  A --> B\n```\nAfter'
    const rawStart = source.indexOf('```mermaid')
    const rawEnd = source.indexOf('\nAfter')
    const initial = createCaretState(source, rawStart + 5)
    const api = createApi({
      inspectMermaid: vi.fn(async () => ({
        model: { source: 'flowchart TD\n  A --> B' },
        existing: true,
        range: createSourceRangeForSelection({
          source,
          mainFilePath: initial.workspace.mainFilePath,
          selection: { start: rawStart, end: rawEnd }
        })!
      })),
      prepareMermaidEdit: vi.fn(async ({ model }) => ({
        replacement: `\`\`\`mermaid\n${model.source}\n\`\`\``,
        replaceStartOffset: rawStart,
        replaceEndOffset: rawEnd
      }))
    })
    await renderHarness(initial, api)

    act(() => harness?.controller.open())
    await act(async () => { await Promise.resolve() })
    expect(harness?.controller.model.source).toBe('flowchart TD\n  A --> B')
    act(() => harness?.controller.setSource('stateDiagram-v2\n  [*] --> Ready'))
    await act(async () => vi.advanceTimersByTimeAsync(260))
    act(() => harness?.controller.insert())

    expect(readSource()).toBe(
      '#show raw.where(lang: "mermaid"): it => rect[Diagram]\n```mermaid\nstateDiagram-v2\n  [*] --> Ready\n```\nAfter'
    )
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
    const controller = useMermaidEditorController({
      showApi: undefined,
      documentIntelligence: api,
      editorState: state,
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

function createApi(overrides: Partial<TylinaApi['documentIntelligence']> = {}): TylinaApi['documentIntelligence'] {
  return {
    inspectMermaid: vi.fn(async () => ({
      model: {
        source: 'flowchart TD\n  N1("Start")\n  N2["Finish"]\n  N1 --> N2'
      },
      existing: false
    })),
    prepareMermaidEdit: vi.fn(async ({ model }) => ({
      replacement: `#{\n  import "@preview/mmdr:0.2.2": mermaid\n  mermaid(\n(\`\`\`mermaid\n${model.source}\n\`\`\`).text\n  )\n}`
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
