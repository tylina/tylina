// @vitest-environment happy-dom
import { requireMainFile } from '../helpers/main-file'
import { act, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import type { WorkspacePersistenceApi } from '@tylina/editor-host/workspace-persistence'
import {
  applySelectedSourceRange,
  createInitialEditorState,
  createSourceRangeForSelection,
  type EditorState
} from '../../src/editor/state'
import { EditorSourceRuntime } from '../../src/editor/source-repository/editor-source-runtime'
import { initializeTylinaMonacoServices } from '../../src/editor/source-repository/monaco-workspace-edit-bridge'
import type { SourceEditorLanguageServiceSession } from '../../src/source-editor/language-service/session'
import { useImagePasteController } from '../../src/images/use-image-paste-controller'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let container: HTMLDivElement | null = null
let root: ReturnType<typeof createRoot> | null = null
let runtime: EditorSourceRuntime | null = null
let harness: {
  controller: ReturnType<typeof useImagePasteController>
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

describe('image paste controller', () => {
  test('inserts a menu image through the same resource and source transaction', async () => {
    const initial = createCaretState('Hello', 5)
    const preparePastedWorkspaceImage = vi.fn(async () => ({
      resource: {
        path: '/untitled/assets/local.png',
        kind: 'image' as const,
        contentsBase64: 'AQID'
      },
      relativePath: 'assets/local.png'
    }))
    await renderHarness(initial, {
      languageServiceSession: createLanguageSession([{ mode: 'markup' }]),
      workspacePersistence: createWorkspacePersistence({ preparePastedWorkspaceImage })
    })

    await act(async () => {
      harness?.controller.insertImage({
        kind: 'insert',
        mimeType: 'image/png',
        contentsBase64: 'AQID',
        suggestedName: 'local.png'
      })
      await vi.waitFor(() => expect(readSource()).toBe(
        'Hello#image("assets/local.png")'
      ))
    })

    expect(preparePastedWorkspaceImage).toHaveBeenCalledWith(expect.objectContaining({
      mimeType: 'image/png',
      contentsBase64: 'AQID',
      suggestedName: 'local.png'
    }))
    expect(runtime?.repository.getSnapshot().resources.get('/untitled/assets/local.png'))
      .toEqual(expect.objectContaining({ contentsBase64: 'AQID' }))
  })

  test('shows a useful notice when the menu clipboard contains no image', async () => {
    await renderHarness(createCaretState('Hello', 5), {
      languageServiceSession: createLanguageSession([{ mode: 'markup' }]),
      workspacePersistence: createWorkspacePersistence()
    })

    act(() => harness?.controller.insertImage({ kind: 'error', reason: 'empty-clipboard' }))

    expect(harness?.controller.notice).toEqual({
      kind: 'error',
      message: 'image.emptyClipboard'
    })
    expect(readSource()).toBe('Hello')
  })

  test('does not mutate canonical source or resources while a Preamble draft is active', async () => {
    const initial = {
      ...createCaretState('Hello', 5),
      activeEditingSurface: 'preamble' as const
    }
    const preparePastedWorkspaceImage = vi.fn()
    await renderHarness(initial, {
      languageServiceSession: createLanguageSession([{ mode: 'markup' }]),
      workspacePersistence: createWorkspacePersistence({ preparePastedWorkspaceImage })
    })

    act(() => harness?.controller.insertImage({
      kind: 'insert',
      mimeType: 'image/png',
      contentsBase64: 'AQID'
    }))

    expect(harness?.controller.notice).toEqual({
      kind: 'error',
      message: 'image.finishPreamble'
    })
    expect(preparePastedWorkspaceImage).not.toHaveBeenCalled()
    expect(readSource()).toBe('Hello')
  })

  test.each(['before paste', 'during preparation'])('pastes atomically after a mode-only refresh %s', async (timing) => {
    const initial = createCaretState('Hello', 5)
    const image = new File([new Uint8Array([1, 2, 3])], 'diagram.png', { type: 'image/png' })
    const imageResource = {
      resource: {
        path: '/untitled/assets/diagram.png',
        kind: 'image' as const,
        contentsBase64: 'AQID'
      },
      relativePath: 'assets/diagram.png'
    }
    const prepared = createDeferred<typeof imageResource>()
    const preparePastedWorkspaceImage = vi.fn(() => prepared.promise)
    await renderHarness(initial, {
      languageServiceSession: createLanguageSession([{ mode: 'markup' }]),
      workspacePersistence: createWorkspacePersistence({ preparePastedWorkspaceImage })
    })
    const repository = runtime!.repository
    const before = repository.getSnapshot()
    const filePath = requireMainFile(before)
    const selection = harness?.state.selectedSourceRange
    const refreshFileMode = () => {
      runtime!.syncWorkspace({
        ...initial.workspace,
        entryModes: { ...initial.workspace.entryModes, [filePath]: 0o600 }
      })
      const refreshed = repository.getSnapshot()
      expect(refreshed.revision).toBe(before.revision + 1)
      expect(refreshed.sourceRevision).toBe(before.sourceRevision)
      expect(refreshed.id).toBe(before.id)
      expect(refreshed.rootPath).toBe(before.rootPath)
      expect(refreshed.mainFilePath).toBe(filePath)
      expect(refreshed.files.get(filePath)?.version).toBe(before.files.get(filePath)?.version)
      expect(harness?.state.selectedSourceRange).toEqual(selection)
    }
    if (timing === 'before paste') refreshFileMode()
    const event = createPasteEvent(image)

    await act(async () => {
      harness?.controller.handlePasteCapture(event)
      await vi.waitFor(() => expect(preparePastedWorkspaceImage).toHaveBeenCalledOnce())
      if (timing === 'during preparation') refreshFileMode()
      prepared.resolve(imageResource)
      await vi.waitFor(() => expect(readSource()).toBe('Hello#image("assets/diagram.png")'))
    })

    expect(event.preventDefault).toHaveBeenCalledOnce()
    expect(event.stopPropagation).toHaveBeenCalledOnce()
    expect(runtime?.repository.getSnapshot().resources.get('/untitled/assets/diagram.png'))
      .toEqual({
        path: '/untitled/assets/diagram.png',
        kind: 'image',
        contentsBase64: 'AQID'
      })
    expect(harness?.state.selectedSourceRange?.start.offset).toBe('Hello'.length)
    expect(harness?.state.selectedSourceRange?.end.offset).toBe(
      'Hello#image("assets/diagram.png")'.length
    )

    await act(async () => { await repository.undo(filePath) })
    expect(readSource()).toBe('Hello')
    expect(repository.getSnapshot().resources.has('/untitled/assets/diagram.png')).toBe(false)
  })

  test('does not intercept ordinary text paste', async () => {
    const initial = createCaretState('Hello', 5)
    await renderHarness(initial, {
      languageServiceSession: createLanguageSession([{ mode: 'markup' }]),
      workspacePersistence: createWorkspacePersistence()
    })
    const event = createTextPasteEvent()

    act(() => harness?.controller.handlePasteCapture(event))

    expect(event.preventDefault).not.toHaveBeenCalled()
    expect(event.stopPropagation).not.toHaveBeenCalled()
    expect(readSource()).toBe('Hello')
  })

  test('leaves mixed Document HTML and image items to the rich paste controller', async () => {
    const initial = createCaretState('Hello', 5)
    const preparePastedWorkspaceImage = vi.fn()
    await renderHarness(initial, {
      languageServiceSession: createLanguageSession([{ mode: 'markup' }]),
      workspacePersistence: createWorkspacePersistence({ preparePastedWorkspaceImage })
    })
    const event = createPasteEvent(
      new File([new Uint8Array([1])], 'image.png', { type: 'image/png' })
    )
    Object.assign(event.clipboardData, {
      getData: (type: string) => type === 'text/html'
        ? '<p>Text <img src="https://example.com/image.png"></p>'
        : 'Text'
    })

    expect(harness?.controller.handlePasteCapture(event)).toBe(false)
    expect(event.preventDefault).not.toHaveBeenCalled()
    expect(preparePastedWorkspaceImage).not.toHaveBeenCalled()
  })

  test('does not intercept image paste outside editor surfaces such as the terminal', async () => {
    const initial = createCaretState('Hello', 5)
    const preparePastedWorkspaceImage = vi.fn()
    await renderHarness(initial, {
      languageServiceSession: createLanguageSession([{ mode: 'markup' }]),
      workspacePersistence: createWorkspacePersistence({ preparePastedWorkspaceImage })
    })
    const event = createPasteEvent(
      new File([new Uint8Array([1])], 'image.png', { type: 'image/png' })
    )
    const eventTarget = event.target as HTMLElement
    eventTarget.className = 'workspaceTerminal'

    act(() => harness?.controller.handlePasteCapture(event))

    expect(event.preventDefault).not.toHaveBeenCalled()
    expect(preparePastedWorkspaceImage).not.toHaveBeenCalled()
  })

  test('does not leave a resource when source changes during image preparation', async () => {
    const resource = {
      path: '/untitled/assets/diagram.png',
      kind: 'image' as const,
      contentsBase64: 'AQID'
    }
    const prepared = createDeferred<{ resource: typeof resource; relativePath: string }>()
    const preparePastedWorkspaceImage = vi.fn(() => prepared.promise)
    await renderHarness(createCaretState('Hello', 5), {
      languageServiceSession: createLanguageSession([{ mode: 'markup' }]),
      workspacePersistence: createWorkspacePersistence({ preparePastedWorkspaceImage })
    })
    const event = createPasteEvent(
      new File([new Uint8Array([1, 2, 3])], 'diagram.png', { type: 'image/png' })
    )
    await act(async () => {
      harness?.controller.handlePasteCapture(event)
      await vi.waitFor(() => expect(preparePastedWorkspaceImage).toHaveBeenCalledOnce())
    })

    const repository = runtime!.repository
    const snapshot = repository.getSnapshot()
    const filePath = requireMainFile(snapshot)
    const result = repository.applyDocumentTextEdit({
      workspaceId: snapshot.id,
      workspaceRevision: snapshot.revision,
      filePath,
      fileVersion: snapshot.files.get(filePath)!.version,
      edits: [{ start: 5, end: 5, insert: '!' }],
      operation: { kind: 'typing', text: '!' },
      beforeSelection: { anchor: 5, head: 5 },
      afterSelection: { anchor: 6, head: 6 }
    })
    expect(result.status).toBe('applied')
    await act(async () => {
      prepared.resolve({ resource, relativePath: 'assets/diagram.png' })
    })
    expect(harness?.controller.notice).toEqual({ kind: 'error', message: 'image.stale' })
    expect(readSource()).toBe('Hello!')
    expect(repository.getSnapshot().resources.has(resource.path)).toBe(false)
  })

  test('rejects a delayed mode response after canonical source changes without writing a file', async () => {
    const initial = createCaretState('Hello', 5)
    const mode = createDeferred<unknown>()
    const preparePastedWorkspaceImage = vi.fn()
    await renderHarness(initial, {
      languageServiceSession: createLanguageSession(mode.promise),
      workspacePersistence: createWorkspacePersistence({ preparePastedWorkspaceImage })
    })
    const event = createPasteEvent(
      new File([new Uint8Array([1])], 'image.png', { type: 'image/png' })
    )

    act(() => harness?.controller.handlePasteCapture(event))
    const snapshot = runtime!.repository.getSnapshot()
    runtime!.repository.applyDocumentTextEdit({
      workspaceId: snapshot.id,
      workspaceRevision: snapshot.revision,
      filePath: requireMainFile(snapshot),
      fileVersion: snapshot.files.get(requireMainFile(snapshot))?.version ?? -1,
      edits: [{ start: 5, end: 5, insert: '!' }],
      operation: { kind: 'typing', text: '!' },
      beforeSelection: { anchor: 5, head: 5 },
      afterSelection: { anchor: 6, head: 6 }
    })

    await act(async () => {
      mode.resolve([{ mode: 'markup' }])
      await new Promise((resolve) => window.setTimeout(resolve, 50))
    })

    expect(preparePastedWorkspaceImage).not.toHaveBeenCalled()
    expect(readSource()).toBe('Hello!')
    expect(harness?.controller.notice?.kind).toBe('error')
  })
})

async function renderHarness(
  initialState: EditorState,
  dependencies: {
    languageServiceSession: SourceEditorLanguageServiceSession
    workspacePersistence: WorkspacePersistenceApi
  }
): Promise<void> {
  runtime = new EditorSourceRuntime({ workspace: initialState.workspace })
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)

  function Harness(): null {
    const [state, setState] = useState(initialState)
    const stateRef = useRef(state)
    stateRef.current = state
    const controller = useImagePasteController({
      ...dependencies,
      hasActiveSourceLens: false,
      editorStateRef: stateRef,
      setEditorState: setState,
      sourceRepository: () => runtime!.repository,
      restorePreambleFocus: () => undefined,
      t: (key, values) => `${key}${values?.path ? `:${values.path}` : ''}`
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

function createLanguageSession(response: unknown): SourceEditorLanguageServiceSession {
  return {
    client: {} as never,
    supportsCompletionItemResolve: () => false,
    whenDocumentReady: vi.fn(async () => true),
    syncDocument: vi.fn(),
    requestEphemeralCompletion: vi.fn(),
    exportDocument: vi.fn(),
    executeSyncedCommand: vi.fn(async () => await response) as never,
    requestSyncedDocumentSymbols: vi.fn(),
    requestSyncedWorkspaceSymbols: vi.fn(),
    requestSyncedFileRename: vi.fn(),
    closeDocument: vi.fn(),
    closeWorkspaceDocuments: vi.fn(),
    dispose: vi.fn()
  }
}

function createWorkspacePersistence(
  overrides: Partial<WorkspacePersistenceApi> = {}
): WorkspacePersistenceApi {
  return {
    preparePastedWorkspaceImage: vi.fn(),
    ...overrides
  } as unknown as WorkspacePersistenceApi
}

function createPasteEvent(image: File) {
  const target = document.createElement('div')
  target.className = 'documentSurface'
  return {
    target,
    clipboardData: {
      items: [{ kind: 'file', type: image.type, getAsFile: () => image }],
      files: []
    } as unknown as DataTransfer,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn()
  } as unknown as Parameters<ReturnType<typeof useImagePasteController>['handlePasteCapture']>[0] & {
    preventDefault: ReturnType<typeof vi.fn>
    stopPropagation: ReturnType<typeof vi.fn>
  }
}

function createTextPasteEvent() {
  const target = document.createElement('div')
  target.className = 'documentSurface'
  return {
    target,
    clipboardData: {
      items: [{ kind: 'string', type: 'text/plain', getAsFile: () => null }],
      files: []
    } as unknown as DataTransfer,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn()
  } as unknown as ReturnType<typeof createPasteEvent>
}

function readSource(): string | undefined {
  const snapshot = runtime?.repository.getSnapshot()
  return snapshot?.files.get(requireMainFile(snapshot))?.text.getText()
}

function createDeferred<T>(): { promise: Promise<T>; resolve(value: T): void } {
  let resolve: (value: T) => void = () => undefined
  const promise = new Promise<T>((innerResolve) => {
    resolve = innerResolve
  })
  return { promise, resolve }
}
