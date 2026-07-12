// @vitest-environment happy-dom

import { act, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { TylinaApi } from '../../../src/shared/document-intelligence'
import {
  applyRenderedSvgPages,
  applySelectedSourceRange,
  createInitialEditorState,
  type EditorState
} from '../../../src/renderer/src/editor/state'
import type { DocumentSourceCommands } from '../../../src/renderer/src/editor/source-repository/document-source-commands'
import {
  useDocumentTargetResolution,
  type DocumentTargetResolutionController
} from '../../../src/renderer/src/document/use-document-target-resolution'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let container: HTMLDivElement | null = null
let root: ReturnType<typeof createRoot> | null = null

afterEach(() => {
  act(() => {
    root?.unmount()
    container?.remove()
  })
  root = null
  container = null
})

describe('document target resolution commands', () => {
  test('unwraps only a provider-confirmed matching inline pair', async () => {
    const state = selectedState('_emph_', 0, 6)
    const pairRange = sourceRange(state, 0, 6)
    const contentRange = sourceRange(state, 1, 5)
    const documentTargetForSourceOffset = vi.fn().mockResolvedValue({
      kind: 'visibleStructure',
      range: pairRange,
      paired: { kind: 'emph', contentRange }
    })
    const sourceCommands = commandSpies()
    const controller = await renderController({
      state,
      documentTargetForSourceOffset,
      sourceCommands
    })

    await act(async () => {
      controller.toggleDocumentInlineStyle('emph')
      await Promise.resolve()
    })

    expect(sourceCommands.unwrapPair).toHaveBeenCalledWith(pairRange, contentRange)
    expect(sourceCommands.wrapSelection).not.toHaveBeenCalled()
  })

  test('wraps when the provider does not confirm the requested style', async () => {
    const state = selectedState('text', 0, 4)
    const sourceCommands = commandSpies()
    const controller = await renderController({
      state,
      documentTargetForSourceOffset: vi.fn().mockResolvedValue(null),
      sourceCommands
    })

    await act(async () => {
      controller.toggleDocumentInlineStyle('strong')
      await Promise.resolve()
    })

    expect(sourceCommands.wrapSelection).toHaveBeenCalledWith('*')
    expect(sourceCommands.unwrapPair).not.toHaveBeenCalled()
  })

  test('deletes an empty provider-confirmed pair in one source edit', async () => {
    const state = selectedState('__', 1, 1)
    const pairRange = sourceRange(state, 0, 2)
    const contentRange = sourceRange(state, 1, 1)
    const sourceCommands = commandSpies()
    const controller = await renderController({
      state,
      documentTargetForSourceOffset: vi.fn().mockResolvedValue({
        kind: 'visibleStructure',
        range: pairRange,
        paired: { kind: 'emph', contentRange }
      }),
      sourceCommands
    })

    await act(async () => {
      controller.resolveDocumentDeletion('backspace')
      await Promise.resolve()
    })

    expect(sourceCommands.deleteRange).toHaveBeenCalledWith(pairRange)
    expect(sourceCommands.delete).not.toHaveBeenCalled()
  })
})

async function renderController({
  state,
  documentTargetForSourceOffset,
  sourceCommands
}: {
  state: EditorState
  documentTargetForSourceOffset: ReturnType<typeof vi.fn>
  sourceCommands: ReturnType<typeof commandSpies>
}): Promise<DocumentTargetResolutionController> {
  let controller: DocumentTargetResolutionController | null = null
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)

  await act(async () => {
    root?.render(
      <ControllerHarness
        initialState={state}
        documentIntelligence={{
          documentTargetForSourceOffset,
          labelAttachTargetForSourceOffset: vi.fn()
        } as unknown as TylinaApi['documentIntelligence']}
        sourceCommands={sourceCommands as unknown as DocumentSourceCommands}
        onController={(next) => {
          controller = next
        }}
      />
    )
  })

  if (!controller) {
    throw new Error('controller did not render')
  }
  return controller
}

function ControllerHarness({
  initialState,
  documentIntelligence,
  sourceCommands,
  onController
}: {
  initialState: EditorState
  documentIntelligence: TylinaApi['documentIntelligence']
  sourceCommands: DocumentSourceCommands
  onController(controller: DocumentTargetResolutionController): void
}): null {
  const [state, setState] = useState(initialState)
  const stateRef = useRef(state)
  stateRef.current = state
  onController(useDocumentTargetResolution({
    documentIntelligence,
    editorStateRef: stateRef,
    setEditorState: setState,
    sourceCommands,
    openSourceLensDraft: vi.fn()
  }))
  return null
}

function commandSpies() {
  return {
    delete: vi.fn(),
    deleteRange: vi.fn(),
    insertText: vi.fn(),
    unwrapPair: vi.fn(),
    wrapSelection: vi.fn()
  }
}

function selectedState(source: string, start: number, end: number): EditorState {
  const initial = applyRenderedSvgPages(createInitialEditorState(source), [{
    pageIndex: 0,
    pageSize: { width: 595, height: 842 },
    svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
  }])
  return applySelectedSourceRange(initial, sourceRange(initial, start, end))
}

function sourceRange(state: EditorState, start: number, end: number) {
  const filePath = state.workspace.mainFilePath
  return {
    filePath,
    start: { path: filePath, offset: start, line: 0, column: start },
    end: { path: filePath, offset: end, line: 0, column: end }
  }
}
