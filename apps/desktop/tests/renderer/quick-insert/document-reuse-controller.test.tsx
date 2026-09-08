// @vitest-environment happy-dom
import { requireMainFile } from '../helpers/main-file'
import { act, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import type {
  DocumentReuseItem,
  SourceCommandPlan
} from '@tylina/document-intelligence'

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
  useDocumentReuseController
} from '../../../../../packages/editor/src/quick-insert/use-document-reuse-controller'
import {
  registerMonacoCommandTarget,
  type MonacoCommandTargetHandle
} from '../../../../../packages/editor/src/source-editor/monaco/active-editor-command'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

type DocumentReuseApi = Pick<
  TylinaApi['documentIntelligence'],
  | 'documentReuseItems'
  | 'prepareDocumentReuseInsertion'
  | 'validateWorkspace'
>

let container: HTMLDivElement | null = null
let root: ReturnType<typeof createRoot> | null = null
let runtime: EditorSourceRuntime | null = null
let commandTarget: MonacoCommandTargetHandle | null = null
let harness: {
  controller: ReturnType<typeof useDocumentReuseController>
  editorStateRef: { current: EditorState }
} | null = null

beforeAll(() => initializeTylinaMonacoServices())

afterEach(() => {
  act(() => {
    root?.unmount()
    container?.remove()
  })
  runtime?.dispose()
  commandTarget?.dispose()
  for (const model of monaco.editor.getModels()) model.dispose()
  container = null
  root = null
  runtime = null
  commandTarget = null
  harness = null
})

describe('document reuse controller', () => {
  test('captures the insertion target and reuses the revision cache', async () => {
    const source = '😀 Intro\n\n#choices(1, 2)\n\nTarget'
    const targetOffset = source.indexOf('Target')
    const initial = createCaretState(source, targetOffset)
    const items = Array.from(
      { length: 14 },
      (_, index) => createReuseItem(initial, source, index)
    )
    const plan: SourceCommandPlan = {
      edits: [{
        startOffset: targetOffset,
        endOffset: targetOffset,
        replacement: '#choices(1, 2)'
      }],
      selectionStartOffset: targetOffset + '#choices(1, 2)'.length,
      selectionEndOffset: targetOffset + '#choices(1, 2)'.length
    }
    const api = createApi(items, plan)
    const applyPlan = vi.fn(() => ({ status: 'applied' as const }))
    await renderHarness(initial, api.value, {
      applySourceCommandPlanAtCapturedRange: applyPlan
    })

    act(() => harness?.controller.open())
    await settleUntil(() => harness?.controller.state.stage === 'ready')
    expect(harness?.controller.state.items).toHaveLength(14)

    harness!.editorStateRef.current = createCaretState(source, source.length)
    let inserted = false
    await act(async () => {
      inserted = await harness!.controller.insert(items[0].id)
    })
    expect(inserted).toBe(true)
    expect(api.prepareDocumentReuseInsertion).toHaveBeenCalledWith(
      expect.objectContaining({
        itemId: items[0].id,
        targetSource: source,
        startOffset: targetOffset,
        endOffset: targetOffset
      })
    )
    expect(applyPlan).toHaveBeenCalledWith({
      filePath: initial.workspace.mainFilePath,
      expectedSource: source,
      expectedRevision: initial.workspace.sourceRevision,
      plan,
      usePlaceholderAnchor: true
    })

    act(() => {
      harness?.controller.cancel()
      harness?.controller.open()
    })
    await settleUntil(() => harness?.controller.state.stage === 'ready')
    expect(api.documentReuseItems).toHaveBeenCalledOnce()
  })

  test('rejects insertion when canonical source changes after discovery', async () => {
    const source = '#choices(1, 2)\n\nTarget'
    const initial = createCaretState(source, source.length)
    const item = createReuseItem(initial, source, 0)
    const api = createApi([item], {
      edits: [],
      selectionStartOffset: source.length,
      selectionEndOffset: source.length
    })
    const applyPlan = vi.fn(() => ({ status: 'applied' as const }))
    await renderHarness(initial, api.value, {
      applySourceCommandPlanAtCapturedRange: applyPlan
    })

    act(() => harness?.controller.open())
    await settleUntil(() => harness?.controller.state.stage === 'ready')
    const snapshot = runtime!.repository.getSnapshot()
    runtime!.repository.applyDocumentTextEdit({
      workspaceId: snapshot.id,
      workspaceRevision: snapshot.revision,
      filePath: requireMainFile(snapshot),
      fileVersion: snapshot.files.get(requireMainFile(snapshot))?.version ?? -1,
      edits: [{ start: source.length, end: source.length, insert: '!' }],
      operation: { kind: 'typing', text: '!' },
      beforeSelection: { anchor: source.length, head: source.length },
      afterSelection: { anchor: source.length + 1, head: source.length + 1 }
    })

    let inserted = true
    await act(async () => {
      inserted = await harness!.controller.insert(item.id)
    })
    expect(inserted).toBe(false)
    expect(harness?.controller.state).toMatchObject({
      stage: 'error',
      issue: 'stale'
    })
    expect(api.prepareDocumentReuseInsertion).not.toHaveBeenCalled()
    expect(applyPlan).not.toHaveBeenCalled()
  })

  test('rejects an invalid whole-workspace Document insertion candidate', async () => {
    const source = '#choices(1, 2)\n\nTarget'
    const initial = createCaretState(source, source.length)
    const item = createReuseItem(initial, source, 0)
    const api = createApi([item], {
      edits: [{
        startOffset: source.length,
        endOffset: source.length,
        replacement: '#choices(1, 2)'
      }],
      selectionStartOffset: source.length + '#choices(1, 2)'.length,
      selectionEndOffset: source.length + '#choices(1, 2)'.length
    })
    api.validateWorkspace.mockResolvedValue({ valid: false })
    const applyPlan = vi.fn()
    await renderHarness(initial, api.value, {
      applySourceCommandPlanAtCapturedRange: applyPlan
    })

    act(() => harness?.controller.open())
    await settleUntil(() => harness?.controller.state.stage === 'ready')
    await act(async () => {
      expect(await harness!.controller.insert(item.id)).toBe(false)
    })

    expect(harness?.controller.state).toMatchObject({
      stage: 'error',
      issue: 'failed'
    })
    expect(api.validateWorkspace).toHaveBeenCalledOnce()
    expect(applyPlan).not.toHaveBeenCalled()
  })

  test('captures and updates the active Source selection as one Monaco edit', async () => {
    let source = '#choices(1, 2) Target'
    const targetOffset = source.indexOf('Target')
    let selection = { start: targetOffset, end: targetOffset }
    const initial = {
      ...createInitialEditorState(source),
      activeEditingSurface: 'source' as const
    }
    const item = createReuseItem(initial, source, 0)
    const replacement = '#choices(1, 2)'
    const plan: SourceCommandPlan = {
      edits: [{
        startOffset: targetOffset,
        endOffset: targetOffset,
        replacement
      }],
      selectionStartOffset: targetOffset + replacement.length,
      selectionEndOffset: targetOffset + replacement.length
    }
    const api = createApi([item], plan)
    const pushUndoStop = vi.fn(() => true)
    const documentApply = vi.fn(() => ({ status: 'applied' as const }))
    const editor = {
      focus: vi.fn(),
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
      pushUndoStop,
      executeEdits: (_owner: string, edits: Array<{
        range: { startColumn: number; endColumn: number }
        text: string
      }>) => {
        for (const edit of [...edits].reverse()) {
          const start = edit.range.startColumn - 1
          const end = edit.range.endColumn - 1
          source = source.slice(0, start) + edit.text + source.slice(end)
        }
        return true
      },
      setSelection: (next: { startColumn: number; endColumn: number }) => {
        selection = {
          start: next.startColumn - 1,
          end: next.endColumn - 1
        }
      }
    }
    commandTarget = registerMonacoCommandTarget(editor, {
      surface: 'source',
      getFilePath: () => initial.workspace.mainFilePath
    })
    commandTarget.activate()
    await renderHarness(initial, api.value, {
      applySourceCommandPlanAtCapturedRange: documentApply
    })

    act(() => harness?.controller.open())
    selection = { start: 0, end: 0 }
    await settleUntil(() => harness?.controller.state.stage === 'ready')
    let inserted = false
    await act(async () => {
      inserted = await harness!.controller.insert(item.id)
    })

    expect(inserted).toBe(true)
    expect(api.prepareDocumentReuseInsertion).toHaveBeenCalledWith(
      expect.objectContaining({
        targetSource: '#choices(1, 2) Target',
        startOffset: targetOffset,
        endOffset: targetOffset
      })
    )
    expect(source).toBe('#choices(1, 2) #choices(1, 2)Target')
    expect(pushUndoStop).toHaveBeenCalledTimes(2)
    expect(api.validateWorkspace).not.toHaveBeenCalled()
    expect(documentApply).not.toHaveBeenCalled()
  })

  test('reports an unavailable insertion target without querying the provider', async () => {
    const initial = createInitialEditorState('#choices(1, 2)')
    const api = createApi([], null)
    await renderHarness(initial, api.value, {
      applySourceCommandPlanAtCapturedRange: vi.fn()
    })

    act(() => harness?.controller.open())
    expect(harness?.controller.state).toMatchObject({
      stage: 'error',
      issue: 'no-target'
    })
    expect(api.documentReuseItems).not.toHaveBeenCalled()
  })
})

function createApi(
  items: DocumentReuseItem[],
  plan: SourceCommandPlan | null
) {
  const documentReuseItems = vi.fn(async () => items)
  const prepareDocumentReuseInsertion = vi.fn(async () => plan)
  const validateWorkspace = vi.fn(async () => ({ valid: true }))
  return {
    documentReuseItems,
    prepareDocumentReuseInsertion,
    validateWorkspace,
    value: {
      documentReuseItems,
      prepareDocumentReuseInsertion,
      validateWorkspace
    } as DocumentReuseApi
  }
}

async function renderHarness(
  initial: EditorState,
  api: DocumentReuseApi,
  documentSourceCommands: {
    applySourceCommandPlanAtCapturedRange: ReturnType<typeof vi.fn>
  }
): Promise<void> {
  runtime = new EditorSourceRuntime({ workspace: initial.workspace })
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)

  function Harness(): null {
    const editorStateRef = useRef(initial)
    const documentSourceCommandsRef = useRef(documentSourceCommands)
    const controller = useDocumentReuseController({
      api,
      editorStateRef,
      sourceRepository: () => runtime!.repository,
      documentSourceCommands: documentSourceCommandsRef as never
    })
    useEffect(() => {
      harness = { controller, editorStateRef }
    })
    return null
  }

  await act(async () => root!.render(<Harness />))
}

function createCaretState(source: string, offset: number): EditorState {
  const initial = createInitialEditorState(source)
  const range = createSourceRangeForSelection({
    source,
    mainFilePath: initial.workspace.mainFilePath,
    selection: { start: offset, end: offset }
  })
  if (!range) throw new Error('Expected a source selection')
  return applySelectedSourceRange(initial, range)
}

function createReuseItem(
  state: EditorState,
  source: string,
  index: number
): DocumentReuseItem {
  const start = source.indexOf('#choices')
  const end = start + '#choices(1, 2)'.length
  const filePath = state.workspace.mainFilePath
  return {
    id: `reuse:${state.workspace.sourceRevision}:${filePath.length}:${filePath}:${start}-${end}:${index}`,
    sourceRevision: state.workspace.sourceRevision,
    callee: index === 0 ? 'choices' : `choices-${index}`,
    summary: '1 · 2',
    range: {
      filePath,
      start: { path: filePath, line: 2, column: 0, offset: start },
      end: { path: filePath, line: 2, column: end - start, offset: end }
    },
    occurrenceCount: 1
  }
}

async function settleUntil(predicate: () => boolean): Promise<void> {
  for (let index = 0; index < 40; index += 1) {
    if (predicate()) return
    await act(async () => Promise.resolve())
  }
  throw new Error('Controller did not settle')
}
