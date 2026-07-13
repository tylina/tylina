// @vitest-environment happy-dom

import { act, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { TylinaApi } from '../../../src/shared/document-intelligence'
import {
  applyDocumentTargetMoveIntent,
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
    const { controller } = await renderController({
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
    const { controller } = await renderController({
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
    const { controller } = await renderController({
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

  test.each([
    ['backspace', 1, 0],
    ['delete', 5, 6]
  ] as const)('moves %s across a protected nonempty pair delimiter without deleting it', async (
    direction,
    caret,
    expectedBoundary
  ) => {
    const state = selectedState('*text*', caret, caret)
    const pairRange = sourceRange(state, 0, 6)
    const contentRange = sourceRange(state, 1, 5)
    const sourceCommands = commandSpies()
    const { controller, getState } = await renderController({
      state,
      documentTargetForSourceOffset: vi.fn().mockResolvedValue({
        kind: 'visibleStructure',
        range: pairRange,
        paired: { kind: 'strong', contentRange }
      }),
      sourceCommands
    })

    await act(async () => {
      controller.resolveDocumentDeletion(direction)
      await Promise.resolve()
    })

    expect(sourceCommands.delete).not.toHaveBeenCalled()
    expect(sourceCommands.deleteRange).not.toHaveBeenCalled()
    expect(getState().documentAnchor?.selectedSourceRange.start.offset).toBe(
      expectedBoundary
    )
  })

  test('moves Backspace at a plain text source boundary into the same anchor state as a pair boundary', async () => {
    const state = selectedState('test', 0, 0)
    const sourceCommands = commandSpies()
    const documentTargetForSourceOffset = vi.fn()
    const { controller, getState } = await renderController({
      state,
      documentTargetForSourceOffset,
      sourceCommands
    })

    await act(async () => {
      controller.resolveDocumentDeletion('backspace')
      await Promise.resolve()
    })

    expect(documentTargetForSourceOffset).not.toHaveBeenCalled()
    expect(sourceCommands.delete).not.toHaveBeenCalled()
    expect(sourceCommands.deleteRange).not.toHaveBeenCalled()
    expect(getState().documentAnchor?.selectedSourceRange).toEqual(sourceRange(state, 0, 0))
  })

  test('serializes rapid paired navigation so the second Right exits the selected pair', async () => {
    const state = selectedState('*text*', 5, 5)
    const pairRange = sourceRange(state, 0, 6)
    const contentRange = sourceRange(state, 1, 5)
    const documentTargetForSourceOffset = vi.fn().mockImplementation((request) =>
      request.context?.selectedStartOffset === 5 &&
      request.context?.selectedEndOffset === 5
        ? Promise.resolve({
            kind: 'visibleStructure',
            range: pairRange,
            paired: { kind: 'strong', contentRange }
          })
        : Promise.resolve(null)
    )
    const { controller, getState } = await renderController({
      state,
      documentTargetForSourceOffset,
      sourceCommands: commandSpies()
    })

    await act(async () => {
      controller.resolveDocumentTargetMove('right')
      controller.resolveDocumentTargetMove('right')
      await new Promise((resolve) => window.setTimeout(resolve, 20))
    })

    expect(documentTargetForSourceOffset).toHaveBeenCalledTimes(2)
    expect(getState().documentAnchor?.selectedSourceRange.start.offset).toBe(6)
  })

  test('atomically creates a provider-planned safe exit after an open-ended target at EOF', async () => {
    const source = '#sym.AA'
    const rendered = selectedState(source, 0, 0)
    const state = applyDocumentTargetMoveIntent(rendered, {
      kind: 'visible-structure',
      range: sourceRange(rendered, 0, source.length),
      returnRange: sourceRange(rendered, 0, 0),
      fromDirection: 'right',
      openEnded: true
    })!
    const prepareSourceEdit = vi.fn().mockResolvedValue({
      replacement: '#sym.AA ',
      trailingSeparator: ' '
    })
    const documentTargetForSourceOffset = vi.fn()
    const sourceCommands = commandSpies()
    const { controller } = await renderController({
      state,
      documentTargetForSourceOffset,
      prepareSourceEdit,
      sourceCommands
    })

    await act(async () => {
      controller.resolveDocumentTargetMove('right')
      await new Promise((resolve) => window.setTimeout(resolve, 20))
    })

    expect(prepareSourceEdit).toHaveBeenCalledWith({
      workspace: state.workspace,
      filePath: state.workspace.mainFilePath,
      startOffset: 0,
      endOffset: source.length,
      replacement: source
    })
    expect(sourceCommands.replaceSelection).toHaveBeenCalledWith('#sym.AA ')
    expect(documentTargetForSourceOffset).not.toHaveBeenCalled()
  })

  test('uses the normal boundary move when an open-ended target already has a separator', async () => {
    const source = '#sym.AA '
    const rendered = selectedState(source, 0, 0)
    const state = applyDocumentTargetMoveIntent(rendered, {
      kind: 'visible-structure',
      range: sourceRange(rendered, 0, '#sym.AA'.length),
      returnRange: sourceRange(rendered, 0, 0),
      fromDirection: 'right',
      openEnded: true
    })!
    const prepareSourceEdit = vi.fn().mockResolvedValue({ replacement: '#sym.AA' })
    const documentTargetForSourceOffset = vi.fn().mockResolvedValue(null)
    const sourceCommands = commandSpies()
    const { controller, getState } = await renderController({
      state,
      documentTargetForSourceOffset,
      prepareSourceEdit,
      sourceCommands
    })

    await act(async () => {
      controller.resolveDocumentTargetMove('right')
      await new Promise((resolve) => window.setTimeout(resolve, 20))
    })

    expect(sourceCommands.replaceSelection).not.toHaveBeenCalled()
    expect(documentTargetForSourceOffset).toHaveBeenCalledWith(
      expect.objectContaining({ offset: source.length })
    )
    expect(getState().documentAnchor?.selectedSourceRange.start.offset).toBe(source.length)
  })

  test('exits a coarse target to its boundary anchor when Up cannot move before it', async () => {
    const source = '<coarse>\n'
    const rendered = selectedState(source, 0, 0)
    const state = applyDocumentTargetMoveIntent(rendered, {
      kind: 'provider-coarse',
      range: sourceRange(rendered, 0, '<coarse>'.length),
      returnRange: sourceRange(rendered, source.length, source.length),
      fromDirection: 'up',
      openEnded: true
    })!
    const documentTargetForSourceOffset = vi.fn()
    const { controller, getState } = await renderController({
      state,
      documentTargetForSourceOffset,
      sourceCommands: commandSpies()
    })

    await act(async () => {
      controller.resolveDocumentTargetMoveFromState(state, 'up')
      await Promise.resolve()
    })

    expect(documentTargetForSourceOffset).not.toHaveBeenCalled()
    expect(getState().documentProviderCoarseTarget).toBeNull()
    expect(getState().documentAnchor?.selectedSourceRange).toEqual(
      sourceRange(rendered, 0, 0)
    )
  })
})

async function renderController({
  state,
  documentTargetForSourceOffset,
  prepareSourceEdit = vi.fn().mockImplementation(({ replacement }) => ({ replacement })),
  sourceCommands
}: {
  state: EditorState
  documentTargetForSourceOffset: ReturnType<typeof vi.fn>
  prepareSourceEdit?: ReturnType<typeof vi.fn>
  sourceCommands: ReturnType<typeof commandSpies>
}): Promise<{
  controller: DocumentTargetResolutionController
  getState(): EditorState
}> {
  let controller: DocumentTargetResolutionController | null = null
  let latestState = state
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)

  await act(async () => {
    root?.render(
      <ControllerHarness
        initialState={state}
        documentIntelligence={{
          documentTargetForSourceOffset,
          labelAttachTargetForSourceOffset: vi.fn(),
          prepareSourceEdit
        } as unknown as TylinaApi['documentIntelligence']}
        sourceCommands={sourceCommands as unknown as DocumentSourceCommands}
        onController={(next) => {
          controller = next
        }}
        onState={(next) => {
          latestState = next
        }}
      />
    )
  })

  if (!controller) {
    throw new Error('controller did not render')
  }
  return {
    controller,
    getState: () => latestState
  }
}

function ControllerHarness({
  initialState,
  documentIntelligence,
  sourceCommands,
  onController,
  onState
}: {
  initialState: EditorState
  documentIntelligence: TylinaApi['documentIntelligence']
  sourceCommands: DocumentSourceCommands
  onController(controller: DocumentTargetResolutionController): void
  onState(state: EditorState): void
}): null {
  const [state, setState] = useState(initialState)
  const stateRef = useRef(state)
  stateRef.current = state
  onState(state)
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
    replaceSelection: vi.fn(),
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
