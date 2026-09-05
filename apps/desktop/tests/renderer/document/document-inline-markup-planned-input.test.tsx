// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { SourceEditPlan } from '@tylina/document-intelligence'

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

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

let root: ReturnType<typeof createRoot> | null = null
let runtime: EditorSourceRuntime | null = null

afterEach(() => {
  act(() => root?.unmount())
  root = null
  runtime?.dispose()
  runtime = null
})

describe('Document inline markup planned input', () => {
  test.each([
    {
      name: 'closing marker',
      brokenPair: '\\*strong',
      caretInPair: '\\*strong'.length,
      selectionOffset: '*strong*'.length
    },
    {
      name: 'opening marker',
      brokenPair: 'strong\\*',
      caretInPair: 0,
      selectionOffset: 1
    }
  ])('reforms a deleted $name from an expanded provider plan', async ({
    brokenPair,
    caretInPair,
    selectionOffset
  }) => {
    const prefix = '前 '
    const suffix = ' 后'
    const source = prefix + brokenPair + suffix
    const caretOffset = prefix.length + caretInPair
    const initial = applySelectedSourceRange(
      createInitialEditorState(source),
      sourceRange(caretOffset)
    )
    const stateRef = { current: initial }
    runtime = new EditorSourceRuntime({ workspace: initial.workspace })
    const sourceCommands = createSourceCommands(stateRef)
    const prepareSourceEdit = vi.fn().mockResolvedValue({
      replacement: '*strong*',
      selectionOffset,
      replaceStartOffset: prefix.length,
      replaceEndOffset: prefix.length + '\\*strong\\*'.length,
      documentInputState: 'complete'
    } satisfies SourceEditPlan)
    const input = await renderPlannedInput({
      stateRef,
      sourceCommands,
      prepareSourceEdit
    })

    input.insertText('*')
    expect(runtime.repository.getModel('/untitled/main.typ').getValue())
      .toBe(prefix + '\\*strong\\*' + suffix)

    await act(async () => {
      for (let index = 0; index < 4; index += 1) await Promise.resolve()
    })
    expect(prepareSourceEdit).toHaveBeenCalledWith(expect.objectContaining({
      startOffset: caretOffset,
      endOffset: caretOffset + 2,
      replacement: '*',
      documentInput: { kind: 'strong', typedText: '*' }
    }))
    expect(runtime.repository.getModel('/untitled/main.typ').getValue())
      .toBe(prefix + '*strong*' + suffix)
    expect(stateRef.current.selectedSourceRange?.start.offset)
      .toBe(prefix.length + selectionOffset)
    expect(stateRef.current.documentAnchor).toBeNull()

    await runtime.repository.undo('/untitled/main.typ')
    expect(runtime.repository.getModel('/untitled/main.typ').getValue())
      .toBe(source)
  })

  test.each([
    {
      name: 'closing marker',
      brokenPair: '\\*strong',
      caretInPair: '\\*strong'.length,
      safePairWithTail: '\\*strong\\*中',
      repairedPairWithTail: '*strong*中',
      selectionOffset: '*strong*中'.length
    },
    {
      name: 'opening marker',
      brokenPair: 'strong\\*',
      caretInPair: 0,
      safePairWithTail: '\\*中strong\\*',
      repairedPairWithTail: '*中strong*',
      selectionOffset: '*中'.length
    }
  ])('rebases rapid text after a repaired $name', async ({
    brokenPair,
    caretInPair,
    safePairWithTail,
    repairedPairWithTail,
    selectionOffset
  }) => {
    const prefix = '前 '
    const suffix = ' 后'
    const source = prefix + brokenPair + suffix
    const caretOffset = prefix.length + caretInPair
    const initial = applySelectedSourceRange(
      createInitialEditorState(source),
      sourceRange(caretOffset)
    )
    const stateRef = { current: initial }
    runtime = new EditorSourceRuntime({ workspace: initial.workspace })
    const sourceCommands = createSourceCommands(stateRef)
    const prepareSourceEdit = vi.fn().mockResolvedValue({
      replacement: repairedPairWithTail,
      selectionOffset,
      replaceStartOffset: prefix.length,
      replaceEndOffset: prefix.length + safePairWithTail.length,
      documentInputState: 'complete'
    } satisfies SourceEditPlan)
    const input = await renderPlannedInput({
      stateRef,
      sourceCommands,
      prepareSourceEdit
    })

    input.insertText('*')
    input.insertText('中')
    expect(runtime.repository.getModel('/untitled/main.typ').getValue())
      .toBe(prefix + safePairWithTail + suffix)

    await act(async () => {
      for (let index = 0; index < 4; index += 1) await Promise.resolve()
    })
    expect(prepareSourceEdit).toHaveBeenCalledTimes(2)
    expect(prepareSourceEdit).toHaveBeenLastCalledWith(expect.objectContaining({
      startOffset: caretOffset,
      endOffset: caretOffset + '\\*中'.length,
      replacement: '*中',
      documentInput: { kind: 'strong', typedText: '*中' }
    }))
    expect(runtime.repository.getModel('/untitled/main.typ').getValue())
      .toBe(prefix + repairedPairWithTail + suffix)
    expect(stateRef.current.selectedSourceRange?.start.offset)
      .toBe(prefix.length + selectionOffset)

    await runtime.repository.undo('/untitled/main.typ')
    expect(runtime.repository.getModel('/untitled/main.typ').getValue())
      .toBe(source)
  })
})

function createSourceCommands(
  stateRef: { current: EditorState }
): DocumentSourceCommands {
  return new DocumentSourceCommands({
    repository: () => runtime!.repository,
    getState: () => stateRef.current,
    setState(update) {
      stateRef.current = update(stateRef.current)
    }
  })
}

async function renderPlannedInput({
  stateRef,
  sourceCommands,
  prepareSourceEdit
}: {
  stateRef: { current: EditorState }
  sourceCommands: DocumentSourceCommands
  prepareSourceEdit: ReturnType<typeof vi.fn>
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
  if (!controller) {
    throw new Error('planned input controller did not render')
  }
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

function sourceRange(offset: number) {
  return {
    filePath: '/untitled/main.typ',
    start: { path: '/untitled/main.typ', offset, line: 0, column: offset },
    end: { path: '/untitled/main.typ', offset, line: 0, column: offset }
  }
}
