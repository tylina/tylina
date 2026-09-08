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
import { useBibliographyController } from '../../../../../packages/editor/src/bibliography/use-controller'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

const entry = {
  key: 'knuth1984',
  title: 'Literate Programming',
  citationSource: '@knuth1984'
}
let container: HTMLDivElement | null = null
let root: ReturnType<typeof createRoot> | null = null
let runtime: EditorSourceRuntime | null = null
let harness: {
  controller: ReturnType<typeof useBibliographyController>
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

describe('bibliography insertion controller', () => {
  test('uses one provider plan and one undoable source transaction', async () => {
    const initial = createCaretState('中文', 1)
    const prepareSourceEdit = vi.fn(async (request: { replacement: string }) => ({
      replacement: `${request.replacement} `,
      trailingSeparator: ' '
    }))
    await renderHarness(initial, { prepareSourceEdit })

    await act(async () => harness?.controller.insertCitation(entry))

    expect(prepareSourceEdit).toHaveBeenCalledWith(expect.objectContaining({
      filePath: initial.workspace.mainFilePath,
      startOffset: 1,
      endOffset: 1,
      replacement: '@knuth1984'
    }))
    expect(readSource()).toBe('中@knuth1984 文')
    expect(harness?.controller.insertionState).toEqual({
      stage: 'success',
      key: 'knuth1984'
    })

    await act(async () => {
      await runtime?.repository.undo(initial.workspace.mainFilePath)
    })
    expect(readSource()).toBe('中文')
  })

  test('rejects a delayed plan after canonical source changes', async () => {
    const initial = createCaretState('AB', 1)
    const deferred = createDeferred<{ replacement: string }>()
    await renderHarness(initial, { prepareSourceEdit: () => deferred.promise })
    let insertion: Promise<void> | undefined
    act(() => {
      insertion = harness?.controller.insertCitation(entry)
    })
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
    await act(async () => {
      deferred.resolve({ replacement: '@knuth1984' })
      await insertion
    })

    expect(readSource()).toBe('AB!')
    expect(harness?.controller.insertionState).toEqual({
      stage: 'error',
      issue: { code: 'stale' }
    })
  })

  test('advances the canonical caret so repeated citation insertion never reuses an old target', async () => {
    const initial = createCaretState('中文', 1)
    await renderHarness(initial, {
      prepareSourceEdit: async (request) => ({ replacement: `${request.replacement} ` })
    })

    await act(async () => harness?.controller.insertCitation(entry))
    await act(async () => harness?.controller.insertCitation(entry))

    expect(readSource()).toBe('中@knuth1984 @knuth1984 文')
  })
})

async function renderHarness(
  initialState: EditorState,
  api: Pick<TylinaApi['documentIntelligence'], 'prepareSourceEdit'>
): Promise<void> {
  runtime = new EditorSourceRuntime({ workspace: initialState.workspace })
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)

  function Harness(): null {
    const [state, setState] = useState(initialState)
    const stateRef = useRef(state)
    stateRef.current = state
    const controller = useBibliographyController({
      api,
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

function readSource(): string | undefined {
  const snapshot = runtime?.repository.getSnapshot()
  return snapshot?.files.get(requireMainFile(snapshot))?.text.getText()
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
