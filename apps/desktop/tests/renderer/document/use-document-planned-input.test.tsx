// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { SourceEditPlan } from '@tylina/document-intelligence'
import type { TylinaApi } from '../../../src/shared/document-intelligence'
import {
  applySelectedSourceRange,
  createInitialEditorState,
  type EditorState
} from '../../../src/renderer/src/editor/state'
import { DocumentSourceCommands } from '../../../src/renderer/src/editor/source-repository/document-source-commands'
import { EditorSourceRuntime } from '../../../src/renderer/src/editor/source-repository/editor-source-runtime'
import {
  useDocumentPlannedInput,
  type DocumentPlannedInputController
} from '../../../src/renderer/src/document/use-document-planned-input'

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

describe('Document provider-planned input', () => {
  test('rebases rapid text into the provider slot without delaying or dropping input', async () => {
    const initial = applySelectedSourceRange(createInitialEditorState('\n'), sourceRange(0))
    const stateRef = { current: initial }
    runtime = new EditorSourceRuntime({ workspace: initial.workspace })
    const sourceCommands = new DocumentSourceCommands({
      repository: () => runtime!.repository,
      getState: () => stateRef.current,
      setState(update) {
        stateRef.current = update(stateRef.current)
      }
    })
    let resolvePlan: ((plan: SourceEditPlan) => void) | null = null
    const prepareSourceEdit = vi.fn(
      () =>
        new Promise<SourceEditPlan>((resolve) => {
          resolvePlan = resolve
        })
    )
    let controller: DocumentPlannedInputController | null = null
    root = createRoot(document.createElement('div'))

    await act(async () => {
      root?.render(
        <Harness
          stateRef={stateRef}
          sourceCommands={sourceCommands}
          documentIntelligence={
            { prepareSourceEdit } as unknown as TylinaApi['documentIntelligence']
          }
          onController={(value) => {
            controller = value
          }}
        />
      )
    })

    const input = controller as DocumentPlannedInputController | null
    if (!input) {
      throw new Error('planned input controller did not render')
    }
    input.insertText('/')
    input.insertText('t')
    input.insertText('e')
    input.insertText('s')
    input.insertText('t')

    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe('/test\n')
    expect(prepareSourceEdit).toHaveBeenCalledWith({
      workspace: expect.objectContaining({
        sourceRevision: 1,
        files: expect.objectContaining({
          '/untitled/main.typ': expect.objectContaining({ contents: '/\n' })
        })
      }),
      filePath: '/untitled/main.typ',
      startOffset: 0,
      endOffset: 1,
      replacement: '/'
    })

    await act(async () => {
      resolvePlan?.({ replacement: '/ :', selectionOffset: 2 })
      await Promise.resolve()
    })

    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe('/ test:\n')
    expect(stateRef.current.selectedSourceRange?.start.offset).toBe('/ test'.length)
    expect(stateRef.current.documentAnchor?.selectedSourceRange).toEqual(
      stateRef.current.selectedSourceRange
    )

    await runtime.repository.undo('/untitled/main.typ')
    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe('\n')
  })
})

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
  onController(
    useDocumentPlannedInput({
      documentIntelligence,
      editorStateRef: stateRef,
      sourceCommands
    })
  )
  return null
}

function sourceRange(offset: number) {
  return {
    filePath: '/untitled/main.typ',
    start: { path: '/untitled/main.typ', offset, line: 0, column: offset },
    end: { path: '/untitled/main.typ', offset, line: 0, column: offset }
  }
}
