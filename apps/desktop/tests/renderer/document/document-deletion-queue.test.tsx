// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { TylinaApi } from '../../../src/shared/document-intelligence'
import {
  applyRenderedSvgPages,
  applySelectedSourceRange,
  createInitialEditorState,
  type EditorState
} from '../../../src/renderer/src/editor/state'
import { DocumentSourceCommands } from '../../../src/renderer/src/editor/source-repository/document-source-commands'
import { EditorSourceRuntime } from '../../../src/renderer/src/editor/source-repository/editor-source-runtime'
import {
  useDocumentTargetResolution,
  type DocumentTargetResolutionController
} from '../../../src/renderer/src/document/use-document-target-resolution'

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

describe('Document deletion command queue', () => {
  test('rebases every queued Backspace on the latest accepted source state', async () => {
    const source = 'test'
    const initialState = applySelectedSourceRange(
      applyRenderedSvgPages(createInitialEditorState(source), [
        {
          pageIndex: 0,
          pageSize: { width: 100, height: 100 },
          svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" />'
        }
      ]),
      sourceRange(source.length)
    )
    const stateRef = { current: initialState }
    runtime = new EditorSourceRuntime({ workspace: initialState.workspace })
    const sourceCommands = new DocumentSourceCommands({
      repository: () => runtime!.repository,
      getState: () => stateRef.current,
      setState(update) {
        stateRef.current = update(stateRef.current)
      }
    })
    let resolveFirstTarget: (() => void) | null = null
    const requestOffsets: number[] = []
    const requestRevisions: number[] = []
    const documentTargetForSourceOffset = vi.fn(async (request) => {
      requestOffsets.push(request.offset)
      requestRevisions.push(request.workspace.sourceRevision)
      if (requestOffsets.length === 1) {
        await new Promise<void>((resolve) => {
          resolveFirstTarget = resolve
        })
      }
      return {
        kind: 'text' as const,
        range: sourceRange(request.offset)
      }
    })
    let controller: DocumentTargetResolutionController | null = null
    const container = document.createElement('div')
    root = createRoot(container)

    await act(async () => {
      root?.render(
        <DeletionControllerHarness
          stateRef={stateRef}
          sourceCommands={sourceCommands}
          documentIntelligence={{
            documentTargetForSourceOffset,
            labelAttachTargetForSourceOffset: vi.fn(),
            validateWorkspace: vi.fn().mockResolvedValue({ valid: true }),
            renderedSelectionBoxesForSourceRange: vi.fn().mockResolvedValue([])
          } as unknown as TylinaApi['documentIntelligence']}
          onController={(nextController) => {
            controller = nextController
          }}
        />
      )
    })

    const activeController = controller as DocumentTargetResolutionController | null
    if (!activeController) {
      throw new Error('deletion controller did not render')
    }
    activeController.resolveDocumentDeletion('backspace')
    activeController.resolveDocumentDeletion('backspace')
    activeController.resolveDocumentDeletion('backspace')
    activeController.resolveDocumentDeletion('backspace')
    expect(requestOffsets).toEqual([3])

    await act(async () => {
      resolveFirstTarget?.()
      await vi.waitFor(() => {
        expect(requestOffsets).toHaveLength(4)
      }, { timeout: 1_000, interval: 5 })
    })

    expect(requestOffsets).toEqual([3, 2, 1, 0])
    expect(requestRevisions).toEqual([0, 1, 2, 3])
    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe('')
    expect(stateRef.current.selectedSourceRange?.start.offset).toBe(0)
  })
})

function DeletionControllerHarness({
  stateRef,
  sourceCommands,
  documentIntelligence,
  onController
}: {
  stateRef: { current: EditorState }
  sourceCommands: DocumentSourceCommands
  documentIntelligence: TylinaApi['documentIntelligence']
  onController(controller: DocumentTargetResolutionController): void
}): null {
  onController(useDocumentTargetResolution({
    documentIntelligence,
    editorStateRef: stateRef,
    setEditorState(update) {
      stateRef.current = typeof update === 'function' ? update(stateRef.current) : update
    },
    sourceCommands,
    openSourceLensDraft: vi.fn()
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
