// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  applySelectedSourceRange,
  createInitialEditorState,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'
import { DocumentSourceCommands } from '../../../../../packages/editor/src/editor/source-repository/document-source-commands'
import { EditorSourceRuntime } from '../../../../../packages/editor/src/editor/source-repository/editor-source-runtime'
import {
  useDocumentPlannedInput,
  type DocumentPlannedInputController
} from '../../../../../packages/editor/src/document/use-document-planned-input'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let root: ReturnType<typeof createRoot> | null = null
let runtime: EditorSourceRuntime | null = null

afterEach(() => {
  act(() => root?.unmount())
  root = null
  runtime?.dispose()
  runtime = null
})

describe('Document text input boundaries', () => {
  test('keeps text after a provider-confirmed pair exit outside the pair', async () => {
    const source = '*bold*'
    const initial = applySelectedSourceRange(
      createInitialEditorState(source),
      sourceRange(source.length)
    )
    const stateRef = { current: initial }
    runtime = new EditorSourceRuntime({ workspace: initial.workspace })
    const prepareSourceEdit = vi.fn(async () => ({
      replacement: '#[]a',
      selectionOffset: 4,
      replaceStartOffset: source.length,
      replaceEndOffset: source.length + 1
    }))
    const input = await renderController({ stateRef, prepareSourceEdit })
    input.noteDocumentTarget({
      kind: 'text',
      range: sourceRange(source.length),
      textInputPlanning: true
    })
    input.noteDocumentTarget({
      kind: 'text',
      range: sourceRange(source.length - 1)
    })

    input.insertText('a')
    expect(modelText()).toBe('*bold*a')

    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(modelText()).toBe('*bold*#[]a')
    expect(stateRef.current.selectedSourceRange?.start.offset).toBe('*bold*#[]a'.length)

    await runtime.repository.undo('/untitled/main.typ')
    expect(modelText()).toBe(source)
  })

  test('keeps the first adjacent text input synchronous and applies its provider plan', async () => {
    const source = '#strong[A].'
    const initial = applySelectedSourceRange(
      createInitialEditorState(source),
      sourceRange(source.length)
    )
    const stateRef = { current: initial }
    runtime = new EditorSourceRuntime({ workspace: initial.workspace })
    const prepareSourceEdit = vi.fn(async () => ({
      replacement: ';.a',
      selectionOffset: 3,
      replaceStartOffset: '#strong[A]'.length,
      replaceEndOffset: '#strong[A].a'.length
    }))
    const input = await renderController({ stateRef, prepareSourceEdit })
    input.noteDocumentTarget({
      kind: 'text',
      range: sourceRange(source.length),
      textInputPlanning: true
    })

    input.insertText('a')
    expect(modelText()).toBe('#strong[A].a')

    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(modelText()).toBe('#strong[A];.a')
    expect(stateRef.current.selectedSourceRange?.start.offset).toBe('#strong[A];.a'.length)
    expect(prepareSourceEdit).toHaveBeenCalledTimes(1)

    input.insertText('b')
    expect(modelText()).toBe('#strong[A];.ab')
    expect(prepareSourceEdit).toHaveBeenCalledTimes(1)

    await runtime.repository.undo('/untitled/main.typ')
    expect(modelText()).toBe(source)
  })

  test('rebases repeated rapid input into the provider-created boundary', async () => {
    const source = '#strong[A].'
    const initial = applySelectedSourceRange(
      createInitialEditorState(source),
      sourceRange(source.length)
    )
    const stateRef = { current: initial }
    runtime = new EditorSourceRuntime({ workspace: initial.workspace })
    let resolvePlan!: (plan: {
      replacement: string
      selectionOffset: number
      replaceStartOffset: number
      replaceEndOffset: number
    }) => void
    const prepareSourceEdit = vi.fn(() => new Promise((resolve) => {
      resolvePlan = resolve
    }))
    const input = await renderController({ stateRef, prepareSourceEdit })
    input.noteDocumentTarget({
      kind: 'text',
      range: sourceRange(source.length),
      textInputPlanning: true
    })

    input.insertText('a')
    input.insertText('a')
    expect(modelText()).toBe('#strong[A].aa')

    await act(async () => {
      resolvePlan({
        replacement: ';.a',
        selectionOffset: 3,
        replaceStartOffset: '#strong[A]'.length,
        replaceEndOffset: '#strong[A].a'.length
      })
      await Promise.resolve()
    })

    expect(modelText()).toBe('#strong[A];.aa')
    expect(stateRef.current.selectedSourceRange?.start.offset).toBe('#strong[A];.aa'.length)
    expect(prepareSourceEdit).toHaveBeenCalledTimes(1)

    await runtime.repository.undo('/untitled/main.typ')
    expect(modelText()).toBe(source)
  })

  test('keeps ordinary text on the zero-provider direct input path', async () => {
    const source = 'Plain.'
    const initial = applySelectedSourceRange(
      createInitialEditorState(source),
      sourceRange(source.length)
    )
    const stateRef = { current: initial }
    runtime = new EditorSourceRuntime({ workspace: initial.workspace })
    const prepareSourceEdit = vi.fn()
    const input = await renderController({ stateRef, prepareSourceEdit })
    input.noteDocumentTarget({
      kind: 'text',
      range: sourceRange(source.length)
    })

    input.insertText('a')

    expect(modelText()).toBe('Plain.a')
    expect(prepareSourceEdit).not.toHaveBeenCalled()
  })

  test('plans a committed IME composition at the same provider boundary', async () => {
    const source = '#strong[A].'
    const initial = applySelectedSourceRange(
      createInitialEditorState(source),
      sourceRange(source.length)
    )
    const stateRef = { current: initial }
    runtime = new EditorSourceRuntime({ workspace: initial.workspace })
    const prepareSourceEdit = vi.fn(async () => ({
      replacement: ';.中',
      selectionOffset: 3,
      replaceStartOffset: '#strong[A]'.length,
      replaceEndOffset: '#strong[A].中'.length
    }))
    const sourceCommands = createSourceCommands(stateRef)
    const input = await renderController({
      stateRef,
      prepareSourceEdit,
      sourceCommands
    })
    input.noteDocumentTarget({
      kind: 'text',
      range: sourceRange(source.length),
      textInputPlanning: true
    })
    expect(sourceCommands.beginComposition()).toBe(true)
    sourceCommands.updateComposition('中')

    input.commitComposition('中')
    expect(modelText()).toBe('#strong[A].中')

    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(modelText()).toBe('#strong[A];.中')
    expect(prepareSourceEdit).toHaveBeenCalledTimes(1)

    await runtime.repository.undo('/untitled/main.typ')
    expect(modelText()).toBe(source)
  })

  test('closes the IME history group when boundary planning fails', async () => {
    const source = '#strong[A].'
    const initial = applySelectedSourceRange(
      createInitialEditorState(source),
      sourceRange(source.length)
    )
    const stateRef = { current: initial }
    runtime = new EditorSourceRuntime({ workspace: initial.workspace })
    const prepareSourceEdit = vi.fn(async () => {
      throw new Error('provider unavailable')
    })
    const sourceCommands = createSourceCommands(stateRef)
    const input = await renderController({
      stateRef,
      prepareSourceEdit,
      sourceCommands
    })
    input.noteDocumentTarget({
      kind: 'text',
      range: sourceRange(source.length),
      textInputPlanning: true
    })
    expect(sourceCommands.beginComposition()).toBe(true)
    sourceCommands.updateComposition('中')

    input.commitComposition('中')
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(modelText()).toBe('#strong[A].中')
    await runtime.repository.undo('/untitled/main.typ')
    expect(modelText()).toBe(source)
  })

  test('rebases a later IME commit into the active boundary history group', async () => {
    const source = '#strong[A].'
    const initial = applySelectedSourceRange(
      createInitialEditorState(source),
      sourceRange(source.length)
    )
    const stateRef = { current: initial }
    runtime = new EditorSourceRuntime({ workspace: initial.workspace })
    let resolvePlan!: (plan: {
      replacement: string
      selectionOffset: number
      replaceStartOffset: number
      replaceEndOffset: number
    }) => void
    const prepareSourceEdit = vi.fn(() => new Promise((resolve) => {
      resolvePlan = resolve
    }))
    const sourceCommands = createSourceCommands(stateRef)
    const input = await renderController({
      stateRef,
      prepareSourceEdit,
      sourceCommands
    })
    input.noteDocumentTarget({
      kind: 'text',
      range: sourceRange(source.length),
      textInputPlanning: true
    })

    input.insertText('a')
    expect(sourceCommands.beginComposition()).toBe(true)
    sourceCommands.updateComposition('中')
    input.commitComposition('中')
    expect(modelText()).toBe('#strong[A].a中')

    await act(async () => {
      resolvePlan({
        replacement: ';.a',
        selectionOffset: 3,
        replaceStartOffset: '#strong[A]'.length,
        replaceEndOffset: '#strong[A].a'.length
      })
      await Promise.resolve()
    })

    expect(modelText()).toBe('#strong[A];.a中')
    await runtime.repository.undo('/untitled/main.typ')
    expect(modelText()).toBe(source)
  })
})

async function renderController({
  stateRef,
  prepareSourceEdit,
  sourceCommands = createSourceCommands(stateRef)
}: {
  stateRef: { current: EditorState }
  prepareSourceEdit: ReturnType<typeof vi.fn>
  sourceCommands?: DocumentSourceCommands
}): Promise<DocumentPlannedInputController> {
  let controller: DocumentPlannedInputController | null = null
  root = createRoot(document.createElement('div'))
  await act(async () => {
    root?.render(
      <Harness
        stateRef={stateRef}
        sourceCommands={sourceCommands}
        documentIntelligence={
          {
            prepareSourceEdit,
            validateWorkspace: vi.fn(async () => ({ valid: true }))
          } as unknown as TylinaApi['documentIntelligence']
        }
        onController={(value) => {
          controller = value
        }}
      />
    )
  })
  if (!controller) throw new Error('planned input controller did not render')
  return controller
}

function Harness({
  stateRef,
  sourceCommands,
  documentIntelligence,
  onController
}: {
  stateRef: { current: EditorState }
  sourceCommands: DocumentSourceCommands
  documentIntelligence: TylinaApi['documentIntelligence']
  onController(controller: DocumentPlannedInputController): void
}): null {
  onController(useDocumentPlannedInput({
    documentIntelligence,
    editorStateRef: stateRef,
    sourceCommands
  }))
  return null
}

function createSourceCommands(stateRef: { current: EditorState }): DocumentSourceCommands {
  return new DocumentSourceCommands({
    repository: () => runtime!.repository,
    getState: () => stateRef.current,
    setState(update) {
      stateRef.current = update(stateRef.current)
    }
  })
}

function modelText(): string {
  return runtime!.repository.getModel('/untitled/main.typ').getValue()
}

function sourceRange(offset: number) {
  return {
    filePath: '/untitled/main.typ',
    start: { path: '/untitled/main.typ', offset, line: 0, column: offset },
    end: { path: '/untitled/main.typ', offset, line: 0, column: offset }
  }
}
