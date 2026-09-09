// @vitest-environment happy-dom
import { requireMainFile } from '../helpers/main-file'
import { act, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import { createInitialEditorState, type EditorState } from '../../../../../packages/editor/src/editor/state'
import { EditorSourceRuntime } from '../../../../../packages/editor/src/editor/source-repository/editor-source-runtime'
import { initializeTylinaMonacoServices } from '../../../../../packages/editor/src/editor/source-repository/monaco-workspace-edit-bridge'
import { createCollapsedSourceRange } from '../../../../../packages/editor/src/editor/source-text'
import { createSourceLensLanguageContext } from '../../../../../packages/editor/src/source-lens/language-context'
import type { SourceLensLanguageContext } from '../../../../../packages/editor/src/source-lens/language-context'
import type { SourceEditorLanguageServiceSession } from '../../../../../packages/editor/src/source-editor/language-service/session'
import { createSourceEditorDocument } from '../../../../../packages/editor/src/source-editor/model'
import {
  registerMonacoCommandTarget,
  type MonacoCommandTargetHandle
} from '../../../../../packages/editor/src/source-editor/monaco/active-editor-command'
import { useSymbolPaletteController } from '../../../../../packages/editor/src/symbols/use-symbol-palette-controller'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let container: HTMLDivElement | null = null
let root: ReturnType<typeof createRoot> | null = null
let runtime: EditorSourceRuntime | null = null
let commandTarget: MonacoCommandTargetHandle | null = null
let harness: {
  controller: ReturnType<typeof useSymbolPaletteController>
  state: EditorState
} | null = null

beforeAll(() => initializeTylinaMonacoServices())

afterEach(() => {
  commandTarget?.dispose()
  act(() => {
    root?.unmount()
    container?.remove()
  })
  runtime?.dispose()
  for (const model of monaco.editor.getModels()) model.dispose()
  commandTarget = null
  container = null
  root = null
  runtime = null
  harness = null
})

describe('Symbol Palette controller', () => {
  test('keeps a Lens-owned picker open and inserts only into the Lens draft', async () => {
    const initialState = createInitialEditorState('$  $')
    const originalDocument = createSourceEditorDocument({
      workspace: initialState.workspace,
      filePath: initialState.workspace.mainFilePath
    })
    const languageContext = createSourceLensLanguageContext({
      document: originalDocument,
      replaceRange: { start: 1, end: 3 },
      value: '  ',
      selection: { start: 1, end: 1 },
      version: originalDocument.version + 1,
      sessionId: 17
    })
    const lens = createLensEditor('  ', { start: 1, end: 1 })
    const languageServiceSession = createLanguageSession()
    commandTarget = registerMonacoCommandTarget(lens.editor, { surface: 'lens' })
    commandTarget.activate()
    await renderHarness(initialState, languageContext, languageServiceSession)

    act(() => harness?.controller.open())
    expect(harness?.controller.sourceLensOwned).toBe(true)
    expect(languageServiceSession.executeSyncedCommand).toHaveBeenCalledOnce()

    await act(async () => {
      await harness?.controller.insertSymbol({
        id: 'sym.alpha',
        category: 'greek',
        value: 'α'
      })
    })

    expect(lens.readValue()).toBe(' alpha ')
    expect(readCanonicalSource()).toBe('$  $')
    expect(harness?.controller.isOpen).toBe(true)
    expect(languageServiceSession.executeSyncedCommand).toHaveBeenCalledOnce()

    act(() => harness?.controller.close())
    await act(async () => new Promise((resolve) => window.setTimeout(resolve, 0)))
    expect(lens.focus).toHaveBeenCalledOnce()
  })

  test('shows the source-only terminator in a markup Lens', async () => {
    const initialState = createInitialEditorState('中\n')
    const originalDocument = createSourceEditorDocument({
      workspace: initialState.workspace,
      filePath: initialState.workspace.mainFilePath
    })
    const languageContext = createSourceLensLanguageContext({
      document: originalDocument,
      replaceRange: { start: 1, end: 1 },
      value: '',
      selection: { start: 0, end: 0 },
      version: originalDocument.version + 1,
      sessionId: 18
    })
    const lens = createLensEditor('', { start: 0, end: 0 })
    commandTarget = registerMonacoCommandTarget(lens.editor, { surface: 'lens' })
    commandTarget.activate()
    await renderHarness(initialState, languageContext, createLanguageSession('markup'))

    act(() => harness?.controller.open())
    await act(async () => {
      await harness?.controller.insertSymbol({
        id: 'sym.alpha',
        category: 'greek',
        value: 'α'
      })
    })

    expect(lens.readValue()).toBe('#sym.alpha;')
    expect(readCanonicalSource()).toBe('中\n')
  })

  test('inserts into the Preamble draft without touching canonical source', async () => {
    const source = '#set text(size: 10pt)\n'
    const initialState = {
      ...createInitialEditorState(source),
      activeEditingSurface: 'preamble' as const
    }
    const document = createSourceEditorDocument({
      workspace: initialState.workspace,
      filePath: initialState.workspace.mainFilePath
    })
    const languageContext = createSourceLensLanguageContext({
      document,
      replaceRange: { start: 0, end: source.length },
      value: source,
      selection: { start: source.length, end: source.length },
      version: document.version + 1,
      sessionId: 19
    })
    const preamble = createLensEditor(source, {
      start: source.length,
      end: source.length
    })
    commandTarget = registerMonacoCommandTarget(preamble.editor, {
      surface: 'preamble',
      getFilePath: () => initialState.workspace.mainFilePath
    })
    commandTarget.activate()
    await renderHarness(
      initialState,
      languageContext,
      createLanguageSession('markup'),
      'preamble'
    )

    act(() => harness?.controller.open())
    await act(async () => {
      await harness?.controller.insertSymbol({
        id: 'sym.alpha',
        category: 'greek',
        value: 'α'
      })
    })

    expect(preamble.readValue()).toBe(`${source}#sym.alpha;`)
    expect(readCanonicalSource()).toBe(source)
  })

  test('prefetches exact syntax modes without changing the insertion callback', async () => {
    const source = '$  $'
    const baseState = createInitialEditorState(source)
    const initialState = {
      ...baseState,
      selectedSourceRange: createCollapsedSourceRange({
        source,
        mainFilePath: baseState.workspace.mainFilePath,
        offset: 2
      })
    }
    const languageServiceSession = createLanguageSession()
    const prepareSourceEdit = vi.fn(async (request: { replacement: string }) => ({
      replacement: request.replacement
    }))
    await renderDocumentHarness(
      initialState,
      languageServiceSession,
      prepareSourceEdit
    )

    const insertSymbol = harness?.controller.insertSymbol
    act(() => harness?.controller.open())
    expect(languageServiceSession.executeSyncedCommand).toHaveBeenCalledTimes(1)

    await act(async () => {
      await harness?.controller.insertSymbol({
        id: 'sym.alpha',
        category: 'greek',
        value: 'α'
      })
    })
    expect(harness?.controller.insertSymbol).toBe(insertSymbol)
    expect(languageServiceSession.executeSyncedCommand).toHaveBeenCalledTimes(2)

    await act(async () => {
      await harness?.controller.insertSymbol({
        id: 'sym.beta',
        category: 'greek',
        value: 'β'
      })
    })
    expect(languageServiceSession.executeSyncedCommand).toHaveBeenCalledTimes(3)
    expect(prepareSourceEdit).toHaveBeenCalledTimes(2)
  })
})

async function renderHarness(
  initialState: EditorState,
  languageContext: SourceLensLanguageContext,
  languageServiceSession: SourceEditorLanguageServiceSession,
  surface: 'lens' | 'preamble' = 'lens'
): Promise<void> {
  runtime = new EditorSourceRuntime({ workspace: initialState.workspace })
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)

  function Harness(): null {
    const [state, setState] = useState(initialState)
    const stateRef = useRef(state)
    stateRef.current = state
    const controller = useSymbolPaletteController({
      api: undefined,
      hasActiveSourceLens: surface === 'lens',
      transientSourceLanguageContext: languageContext,
      languageServiceSession,
      editorStateRef: stateRef,
      setEditorState: setState,
      sourceRepository: () => runtime!.repository,
      documentIntelligence: undefined
    })
    harness = { controller, state }
    return null
  }

  await act(async () => root?.render(<Harness />))
}

async function renderDocumentHarness(
  initialState: EditorState,
  languageServiceSession: SourceEditorLanguageServiceSession,
  prepareSourceEdit: (request: { replacement: string }) => Promise<{
    replacement: string
  }>
): Promise<void> {
  runtime = new EditorSourceRuntime({ workspace: initialState.workspace })
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)

  function Harness(): null {
    const [state, setState] = useState(initialState)
    const stateRef = useRef(state)
    stateRef.current = state
    const controller = useSymbolPaletteController({
      api: undefined,
      hasActiveSourceLens: false,
      transientSourceLanguageContext: null,
      languageServiceSession,
      editorStateRef: stateRef,
      setEditorState: setState,
      sourceRepository: () => runtime!.repository,
      documentIntelligence: { prepareSourceEdit }
    })
    harness = { controller, state }
    return null
  }

  await act(async () => root?.render(<Harness />))
}

function createLanguageSession(
  mode: 'math' | 'markup' = 'math'
): SourceEditorLanguageServiceSession {
  return {
    client: {} as never,
    supportsCompletionItemResolve: () => false,
    whenDocumentReady: vi.fn(async () => true),
    syncDocument: vi.fn(),
    requestEphemeralCompletion: vi.fn(),
    exportDocument: vi.fn(),
    executeSyncedCommand: vi.fn(async () => [{ mode }]) as never,
    requestSyncedDocumentSymbols: vi.fn(),
    requestSyncedWorkspaceSymbols: vi.fn(),
    requestSyncedFileRename: vi.fn(),
    closeDocument: vi.fn(),
    closeWorkspaceDocuments: vi.fn(),
    dispose: vi.fn()
  }
}

function createLensEditor(
  initialValue: string,
  initialSelection: { start: number; end: number }
) {
  let value = initialValue
  let selection = initialSelection
  const focus = vi.fn()
  const model = {
    getValue: () => value,
    getOffsetAt: (position: { column: number }) => position.column - 1,
    getPositionAt: (offset: number) => ({ lineNumber: 1, column: offset + 1 })
  }
  const editor = {
    focus,
    getAction: () => null,
    getModel: () => model,
    getSelection: () => ({
      getStartPosition: () => ({ lineNumber: 1, column: selection.start + 1 }),
      getEndPosition: () => ({ lineNumber: 1, column: selection.end + 1 })
    }),
    pushUndoStop: () => true,
    executeEdits: (_source: string, edits: Array<{
      range: { startColumn: number; endColumn: number }
      text: string
    }>) => {
      const edit = edits[0]
      const start = edit.range.startColumn - 1
      const end = edit.range.endColumn - 1
      value = value.slice(0, start) + edit.text + value.slice(end)
      return true
    },
    setSelection: (next: { startColumn: number; endColumn: number }) => {
      selection = { start: next.startColumn - 1, end: next.endColumn - 1 }
    }
  }
  return { editor, focus, readValue: () => value }
}

function readCanonicalSource(): string | undefined {
  const snapshot = runtime?.repository.getSnapshot()
  return snapshot?.files.get(requireMainFile(snapshot))?.text.getText()
}
