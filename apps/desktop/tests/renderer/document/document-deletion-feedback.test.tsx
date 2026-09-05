// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  applyDocumentPlaceholderAnchorRange,
  applyRenderedSvgPages,
  createInitialEditorState,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'
import { DocumentSourceCommands } from '../../../../../packages/editor/src/editor/source-repository/document-source-commands'
import { EditorSourceRuntime } from '../../../../../packages/editor/src/editor/source-repository/editor-source-runtime'
import {
  useDocumentTargetResolution,
  type DocumentTargetResolutionController
} from '../../../../../packages/editor/src/document/use-document-target-resolution'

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

describe('Document deletion feedback', () => {
  test('retains presented caret feedback when Backspace enters invisible source from an anchor', async () => {
    const source = 'Alpha\n#pagebreak(weak: true)\nBeta\n'
    const invisibleStart = source.indexOf('#pagebreak')
    const invisibleEnd = source.indexOf('\nBeta')
    const caret = source.indexOf('Beta')
    const initialState = applyDocumentPlaceholderAnchorRange(
      applyRenderedSvgPages(createInitialEditorState(source), [
        {
          pageIndex: 0,
          pageSize: { width: 100, height: 100 },
          svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" />'
        }
      ]),
      sourceRange(caret)
    )
    const stateRef = { current: initialState }
    const presentedPosition = {
      pageIndex: 0,
      x: 24,
      y: 48,
      height: 12,
      kind: 'text' as const
    }
    runtime = new EditorSourceRuntime({ workspace: initialState.workspace })
    const sourceCommands = new DocumentSourceCommands({
      repository: () => runtime!.repository,
      getState: () => stateRef.current,
      setState(update) {
        stateRef.current = update(stateRef.current)
      }
    })
    let controller: DocumentTargetResolutionController | null = null
    root = createRoot(document.createElement('div'))

    await act(async () => {
      root?.render(
        <ControllerHarness
          stateRef={stateRef}
          presentedDocumentFeedbackRef={{
            current: { positions: [presentedPosition], selectionBoxes: [] }
          }}
          sourceCommands={sourceCommands}
          documentIntelligence={{
            documentTargetForSourceOffset: vi.fn().mockResolvedValue({
              kind: 'invisibleSource',
              range: sourceRangeBetween(invisibleStart, invisibleEnd)
            }),
            labelAttachTargetForSourceOffset: vi.fn(),
            validateWorkspace: vi.fn(),
            renderedPositionsForSourceOffset: vi.fn().mockResolvedValue([]),
            renderedSelectionBoxesForSourceRange: vi.fn().mockResolvedValue([])
          } as unknown as TylinaApi['documentIntelligence']}
          onController={(nextController) => {
            controller = nextController
          }}
        />
      )
    })

    const activeController = controller as DocumentTargetResolutionController | null
    if (!activeController) throw new Error('deletion controller did not render')
    activeController.resolveDocumentDeletion('backspace')

    await vi.waitFor(() => {
      expect(stateRef.current.documentInvisibleSourceTarget?.anchorBoxes).toEqual([
        { pageIndex: 0, x: 24, y: 48, width: 2, height: 12 }
      ])
    })
    expect(stateRef.current.selectedSourceRange).toEqual(
      sourceRangeBetween(invisibleStart, invisibleEnd)
    )
    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe(source)
  })
})

function ControllerHarness({
  stateRef,
  presentedDocumentFeedbackRef,
  sourceCommands,
  documentIntelligence,
  onController
}: {
  stateRef: { current: EditorState }
  presentedDocumentFeedbackRef: {
    current: {
      positions: EditorState['selectedRenderedPositions']
      selectionBoxes: EditorState['selectedRenderedSelectionBoxes']
    }
  }
  sourceCommands: DocumentSourceCommands
  documentIntelligence: TylinaApi['documentIntelligence']
  onController(controller: DocumentTargetResolutionController): void
}): null {
  onController(useDocumentTargetResolution({
    documentIntelligence,
    editorStateRef: stateRef,
    presentedDocumentFeedbackRef,
    setEditorState(update) {
      stateRef.current = typeof update === 'function' ? update(stateRef.current) : update
    },
    sourceCommands,
    hasSourceLens: () => false,
    openSourceLensDraft: vi.fn()
  }))
  return null
}

function sourceRange(offset: number) {
  return sourceRangeBetween(offset, offset)
}

function sourceRangeBetween(start: number, end: number) {
  return {
    filePath: '/untitled/main.typ',
    start: { path: '/untitled/main.typ', offset: start, line: 0, column: start },
    end: { path: '/untitled/main.typ', offset: end, line: 0, column: end }
  }
}
