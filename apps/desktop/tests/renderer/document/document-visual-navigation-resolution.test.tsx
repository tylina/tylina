// @vitest-environment happy-dom

import { act, useRef, useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { SourceRange } from '@tylina/document-intelligence'

import type { TylinaApi } from '../../../src/shared/document-intelligence'
import {
  applyRenderedSvgPages,
  applySelectedRenderedPositions,
  applySelectedSourceRange,
  createInitialEditorState,
  type EditorState
} from '../../../src/renderer/src/editor/state'
import type { DocumentSourceCommands } from '../../../src/renderer/src/editor/source-repository/document-source-commands'
import {
  useDocumentTargetResolution,
  type DocumentTargetResolutionController
} from '../../../src/renderer/src/document/use-document-target-resolution'
import type { DocumentRenderedPositionPreference } from '../../../src/renderer/src/document/use-rendered-source-feedback'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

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

describe('Document visual-line navigation resolution', () => {
  test('moves from rendered geometry without probing an adjacent source line', async () => {
    const state = renderedCaretState('Alpha bravo charlie', 6, {
      pageIndex: 0,
      x: 72,
      y: 40,
      height: 12,
      kind: 'text'
    })
    const targetRange = sourceRange(state, 12)
    const documentTargetOnAdjacentVisualLine = vi.fn().mockResolvedValue({
      target: { kind: 'text', range: targetRange },
      position: { pageIndex: 0, x: 72, y: 56, height: 12, kind: 'text' },
      preferredX: 72
    })
    const documentTargetForSourceOffset = vi.fn()
    const harness = await renderController({
      state,
      documentTargetOnAdjacentVisualLine,
      documentTargetForSourceOffset
    })

    await act(async () => {
      harness.controller.resolveDocumentTargetMove('down')
      await settleCommands()
    })

    expect(documentTargetOnAdjacentVisualLine).toHaveBeenCalledWith({
      workspace: expect.objectContaining({
        rootPath: state.workspace.rootPath,
        sourceRevision: state.workspace.sourceRevision,
        renderGeneration: state.workspace.renderGeneration
      }),
      filePath: state.workspace.mainFilePath,
      offset: 6,
      direction: 'down',
      origin: { pageIndex: 0, x: 72, y: 40, height: 12 },
      preferredX: 72,
      allowedFilePaths: [state.workspace.mainFilePath],
      context: {
        selectedStartOffset: 6,
        selectedEndOffset: 6,
        originStartOffset: 6,
        originEndOffset: 6,
        direction: 'down'
      }
    })
    expect(documentTargetForSourceOffset).not.toHaveBeenCalled()
    expect(harness.getState().selectedSourceRange).toEqual(targetRange)
  })

  test('uses the returned position and stable preferred x for a queued second move', async () => {
    const state = renderedCaretState('One two three four', 2, {
      pageIndex: 0,
      x: 88,
      y: 24,
      height: 10,
      kind: 'text'
    })
    const firstRange = sourceRange(state, 7)
    const secondRange = sourceRange(state, 13)
    const documentTargetOnAdjacentVisualLine = vi.fn()
      .mockResolvedValueOnce({
        target: { kind: 'text', range: firstRange },
        position: { pageIndex: 0, x: 88, y: 40, height: 14, kind: 'text' },
        preferredX: 88
      })
      .mockResolvedValueOnce({
        target: { kind: 'text', range: secondRange },
        position: { pageIndex: 0, x: 88, y: 60, height: 9, kind: 'text' },
        preferredX: 88
      })
    const harness = await renderController({
      state,
      documentTargetOnAdjacentVisualLine,
      documentTargetForSourceOffset: vi.fn()
    })

    await act(async () => {
      harness.controller.resolveDocumentTargetMove('down')
      harness.controller.resolveDocumentTargetMove('down')
      await settleCommands()
    })

    expect(documentTargetOnAdjacentVisualLine).toHaveBeenCalledTimes(2)
    expect(documentTargetOnAdjacentVisualLine.mock.calls[1]?.[0]).toEqual(
      expect.objectContaining({
        offset: firstRange.start.offset,
        origin: { pageIndex: 0, x: 88, y: 40, height: 14 },
        preferredX: 88
      })
    )
    expect(harness.getState().selectedSourceRange).toEqual(secondRange)
    expect(harness.getPreference()).toEqual(expect.objectContaining({
      filePath: secondRange.filePath,
      offset: secondRange.start.offset,
      verticalNavigation: {
        origin: { pageIndex: 0, x: 88, y: 60, height: 9 },
        preferredX: 88
      }
    }))
  })

  test('does not apply a visual target after the selected range changes', async () => {
    const state = renderedCaretState('Alpha beta gamma', 2, {
      pageIndex: 0,
      x: 40,
      y: 20,
      height: 10,
      kind: 'text'
    })
    let resolveTarget!: (value: unknown) => void
    const pendingTarget = new Promise((resolve) => {
      resolveTarget = resolve
    })
    const harness = await renderController({
      state,
      documentTargetOnAdjacentVisualLine: vi.fn(() => pendingTarget),
      documentTargetForSourceOffset: vi.fn()
    })
    const replacementRange = sourceRange(state, 4)

    await act(async () => {
      harness.controller.resolveDocumentTargetMove('down')
      await Promise.resolve()
    })
    await act(async () => {
      harness.updateState((current) => applySelectedSourceRange(current, replacementRange))
    })
    await act(async () => {
      resolveTarget({
        target: { kind: 'text', range: sourceRange(state, 12) },
        position: { pageIndex: 0, x: 40, y: 36, height: 10, kind: 'text' },
        preferredX: 40
      })
      await settleCommands()
    })

    expect(harness.getState().selectedSourceRange).toEqual(replacementRange)
    expect(harness.getPreference()).toBeNull()
  })

  test('falls back to semantic target navigation when the visual provider declines', async () => {
    const state = renderedCaretState('Alpha\nBeta', 2, {
      pageIndex: 0,
      x: 40,
      y: 20,
      height: 10,
      kind: 'text'
    })
    const targetRange = sourceRangeBetween(state, 6, 10)
    const documentTargetOnAdjacentVisualLine = vi.fn().mockResolvedValue(null)
    const documentTargetForSourceOffset = vi.fn().mockResolvedValue({
      kind: 'invisibleSource',
      range: targetRange
    })
    const harness = await renderController({
      state,
      documentTargetOnAdjacentVisualLine,
      documentTargetForSourceOffset
    })

    await act(async () => {
      harness.controller.resolveDocumentTargetMove('down')
      await settleCommands()
    })

    expect(documentTargetOnAdjacentVisualLine).toHaveBeenCalledOnce()
    expect(documentTargetForSourceOffset).toHaveBeenCalledWith(
      expect.objectContaining({
        filePath: state.workspace.mainFilePath,
        offset: 8,
        context: expect.objectContaining({ direction: 'down' })
      })
    )
    expect(harness.getState().documentInvisibleSourceTarget?.range).toEqual(
      targetRange
    )
    expect(harness.getPreference()).toBeNull()
  })

  test('falls back to semantic target navigation when the visual query fails', async () => {
    const state = renderedCaretState('Alpha\nBeta', 2, {
      pageIndex: 0,
      x: 40,
      y: 20,
      height: 10,
      kind: 'text'
    })
    const targetRange = sourceRange(state, 8)
    const documentTargetForSourceOffset = vi.fn().mockResolvedValue({
      kind: 'text',
      range: targetRange
    })
    const harness = await renderController({
      state,
      documentTargetOnAdjacentVisualLine: vi
        .fn()
        .mockRejectedValue(new Error('sidecar unavailable')),
      documentTargetForSourceOffset
    })

    await act(async () => {
      harness.controller.resolveDocumentTargetMove('down')
      await settleCommands()
    })

    expect(documentTargetForSourceOffset).toHaveBeenCalledOnce()
    expect(harness.getState().selectedSourceRange).toEqual(targetRange)
    expect(harness.getPreference()).toBeNull()
  })

  test('preserves rendered feedback at the last visual line before offering Prefix', async () => {
    const position = {
      pageIndex: 0,
      x: 32,
      y: 24,
      height: 11,
      kind: 'text' as const
    }
    const state = renderedCaretState('Only line', 4, position)
    const openDocumentPrefixForBoundaryMove = vi.fn().mockReturnValue(true)
    const documentTargetOnAdjacentVisualLine = vi.fn().mockResolvedValue(null)
    const documentTargetForSourceOffset = vi.fn()
    const harness = await renderController({
      state,
      documentTargetOnAdjacentVisualLine,
      documentTargetForSourceOffset,
      openDocumentPrefixForBoundaryMove
    })

    await act(async () => {
      harness.controller.resolveDocumentTargetMove('down')
      await settleCommands()
    })

    expect(documentTargetOnAdjacentVisualLine).toHaveBeenCalledOnce()
    expect(documentTargetForSourceOffset).not.toHaveBeenCalled()
    expect(openDocumentPrefixForBoundaryMove).toHaveBeenCalledWith(
      state.selectedSourceRange,
      'down'
    )
    expect(harness.getState().selectedSourceRange).toEqual(state.selectedSourceRange)
    expect(harness.getState().selectedRenderedPositions).toEqual([position])
  })
})

async function renderController({
  state,
  documentTargetOnAdjacentVisualLine,
  documentTargetForSourceOffset,
  openDocumentPrefixForBoundaryMove
}: {
  state: EditorState
  documentTargetOnAdjacentVisualLine: ReturnType<typeof vi.fn>
  documentTargetForSourceOffset: ReturnType<typeof vi.fn>
  openDocumentPrefixForBoundaryMove?: (
    range: SourceRange,
    direction: 'left' | 'right' | 'up' | 'down'
  ) => boolean
}): Promise<{
  controller: DocumentTargetResolutionController
  getState(): EditorState
  getPreference(): DocumentRenderedPositionPreference | null
  updateState: Dispatch<SetStateAction<EditorState>>
}> {
  let controller: DocumentTargetResolutionController | null = null
  let latestState = state
  let preference: DocumentRenderedPositionPreference | null = null
  let updateState: Dispatch<SetStateAction<EditorState>> | null = null
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)

  await act(async () => {
    root?.render(
      <ControllerHarness
        initialState={state}
        documentIntelligence={{
          documentTargetOnAdjacentVisualLine,
          documentTargetForSourceOffset,
          labelAttachTargetForSourceOffset: vi.fn(),
          prepareSourceEdit: vi.fn(({ replacement }) => ({ replacement })),
          validateWorkspace: vi.fn().mockResolvedValue({ valid: true }),
          renderedSelectionBoxesForSourceRange: vi.fn().mockResolvedValue([])
        } as unknown as TylinaApi['documentIntelligence']}
        openDocumentPrefixForBoundaryMove={openDocumentPrefixForBoundaryMove}
        onController={(next) => {
          controller = next
        }}
        onState={(next) => {
          latestState = next
        }}
        onPreference={(next) => {
          preference = next
        }}
        onStateSetter={(next) => {
          updateState = next
        }}
      />
    )
  })

  if (!controller || !updateState) {
    throw new Error('controller did not render')
  }
  return {
    controller,
    getState: () => latestState,
    getPreference: () => preference,
    updateState
  }
}

function ControllerHarness({
  initialState,
  documentIntelligence,
  openDocumentPrefixForBoundaryMove,
  onController,
  onState,
  onPreference,
  onStateSetter
}: {
  initialState: EditorState
  documentIntelligence: TylinaApi['documentIntelligence']
  openDocumentPrefixForBoundaryMove?: (
    range: SourceRange,
    direction: 'left' | 'right' | 'up' | 'down'
  ) => boolean
  onController(controller: DocumentTargetResolutionController): void
  onState(state: EditorState): void
  onPreference(preference: DocumentRenderedPositionPreference | null): void
  onStateSetter(setState: Dispatch<SetStateAction<EditorState>>): void
}): null {
  const [state, setState] = useState(initialState)
  const stateRef = useRef(state)
  const renderedPositionPreferenceRef =
    useRef<DocumentRenderedPositionPreference | null>(null)
  stateRef.current = state
  onState(state)
  onPreference(renderedPositionPreferenceRef.current)
  onStateSetter(setState)
  onController(useDocumentTargetResolution({
    documentIntelligence,
    editorStateRef: stateRef,
    setEditorState: setState,
    renderedPositionPreferenceRef,
    sourceCommands: commandSpies() as unknown as DocumentSourceCommands,
    hasSourceLens: () => false,
    openSourceLensDraft: () => undefined,
    openDocumentPrefixForBoundaryMove
  }))
  return null
}

function renderedCaretState(
  source: string,
  offset: number,
  position: EditorState['selectedRenderedPositions'][number]
): EditorState {
  const initial = applyRenderedSvgPages(createInitialEditorState(source), [{
    pageIndex: 0,
    pageSize: { width: 595, height: 842 },
    svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
  }])
  return applySelectedRenderedPositions(
    applySelectedSourceRange(initial, sourceRange(initial, offset)),
    [position]
  )
}

function sourceRange(state: EditorState, offset: number): SourceRange {
  const filePath = state.workspace.mainFilePath
  return {
    filePath,
    start: { path: filePath, offset, line: 0, column: offset },
    end: { path: filePath, offset, line: 0, column: offset }
  }
}

function sourceRangeBetween(
  state: EditorState,
  startOffset: number,
  endOffset: number
): SourceRange {
  const start = sourceRange(state, startOffset)
  const end = sourceRange(state, endOffset)
  return {
    filePath: start.filePath,
    start: start.start,
    end: end.end
  }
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

async function settleCommands(): Promise<void> {
  await new Promise((resolve) => window.setTimeout(resolve, 30))
}
