// @vitest-environment happy-dom

import { act, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { DocumentTarget, SourceRange } from '@tylina/document-intelligence'
import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  applyDocumentStructureSelectionRange,
  applyRenderedSvgPages,
  applySelectedRenderedSelectionBoxes,
  applySelectedSourceRange,
  createInitialEditorState,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'
import {
  useDocumentPageInteractions,
  type DocumentPageInteractions
} from '../../../../../packages/editor/src/document/page-interactions'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let root: ReturnType<typeof createRoot> | null = null

afterEach(() => {
  act(() => root?.unmount())
  root = null
})

describe('Document structure double click', () => {
  test('selects and requests activation for a provider-confirmed semantic structure', async () => {
    const state = renderedState('#rect[Text]')
    const hitRange = sourceRange(state, 3, 3)
    const structureRange = sourceRange(state, 0, '#rect[Text]'.length)
    const stateRef = { current: state }
    const requestActivation = vi.fn()
    const noteTarget = vi.fn()
    const controller = await renderController({
      stateRef,
      documentIntelligence: provider({
        range: hitRange,
        target: { kind: 'visibleStructure', range: structureRange }
      }),
      requestActivation,
      noteTarget
    })

    await act(async () => {
      controller.handlePreviewPageDoubleClick({
        pageIndex: 0,
        pagePoint: { x: 20, y: 30 }
      })
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    })

    expect(stateRef.current.selectedSourceRange).toEqual(structureRange)
    expect(requestActivation).toHaveBeenCalledWith(structureRange)
    expect(noteTarget).toHaveBeenCalledWith({
      kind: 'visibleStructure',
      range: structureRange
    })
  })

  test('retains resolved geometry when the first click already selected the same structure', async () => {
    const rendered = renderedState('#rect[Text]')
    const hitRange = sourceRange(rendered, 3, 3)
    const structureRange = sourceRange(rendered, 0, '#rect[Text]'.length)
    const selectionBoxes = [
      { pageIndex: 0, x: 20, y: 30, width: 44, height: 12 }
    ]
    const state = applySelectedRenderedSelectionBoxes(
      applyDocumentStructureSelectionRange(rendered, structureRange),
      selectionBoxes
    )
    const stateRef = { current: state }
    const requestActivation = vi.fn()
    const controller = await renderController({
      stateRef,
      documentIntelligence: provider({
        range: hitRange,
        target: { kind: 'visibleStructure', range: structureRange }
      }),
      requestActivation
    })

    await act(async () => {
      controller.handlePreviewPageDoubleClick({
        pageIndex: 0,
        pagePoint: { x: 20, y: 30 }
      })
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    })

    expect(stateRef.current.selectedRenderedSelectionBoxes).toEqual(selectionBoxes)
    expect(requestActivation).toHaveBeenCalledWith(structureRange)
  })

  test('opens the exact existing selection after the preceding clicks collapse it', async () => {
    const rendered = renderedState('alpha beta')
    const selectedRange = sourceRange(rendered, 0, 5)
    const caretRange = sourceRange(rendered, 2, 2)
    const selectionBoxes = [
      { pageIndex: 0, x: 20, y: 30, width: 44, height: 12 }
    ]
    const state = applySelectedRenderedSelectionBoxes(
      applySelectedSourceRange(rendered, selectedRange),
      selectionBoxes
    )
    const stateRef = { current: state }
    const requestActivation = vi.fn()
    const documentIntelligence = provider({
      range: caretRange,
      target: { kind: 'text', range: caretRange }
    })
    const controller = await renderController({
      stateRef,
      documentIntelligence,
      requestActivation
    })
    const pointerPoint = {
      pageIndex: 0,
      pagePoint: { x: 30, y: 25 },
      clientPoint: { x: 30, y: 25 },
      shiftKey: false
    }

    await act(async () => {
      controller.handlePreviewPageDragStart(pointerPoint)
      await controller.handlePreviewPageDragEnd(pointerPoint)
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    })
    expect(stateRef.current.selectedSourceRange).toEqual(caretRange)

    await act(async () => {
      controller.handlePreviewPageDragStart(pointerPoint)
      await controller.handlePreviewPageDragEnd(pointerPoint)
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    })
    expect(stateRef.current.selectedSourceRange).toEqual(caretRange)

    await act(async () => {
      controller.handlePreviewPageDoubleClick({
        pageIndex: pointerPoint.pageIndex,
        pagePoint: pointerPoint.pagePoint
      })
    })

    expect(stateRef.current.selectedSourceRange).toEqual(selectedRange)
    expect(stateRef.current.selectedRenderedSelectionBoxes).toEqual(selectionBoxes)
    expect(requestActivation).toHaveBeenCalledWith(selectedRange)
    expect(documentIntelligence.documentTargetForHit).toHaveBeenCalledTimes(2)
  })

  test('does not reuse a selection from an expired pointer sequence', async () => {
    const rendered = renderedState('alpha beta')
    const selectedRange = sourceRange(rendered, 0, 5)
    const caretRange = sourceRange(rendered, 2, 2)
    const stateRef = {
      current: applySelectedRenderedSelectionBoxes(
        applySelectedSourceRange(rendered, selectedRange),
        [{ pageIndex: 0, x: 20, y: 30, width: 44, height: 12 }]
      )
    }
    const requestActivation = vi.fn()
    const controller = await renderController({
      stateRef,
      documentIntelligence: provider({
        range: caretRange,
        target: {
          kind: 'text',
          range: caretRange,
          textEditRange: sourceRange(rendered, 0, 'alpha beta'.length)
        }
      }),
      requestActivation
    })
    const pointerPoint = {
      pageIndex: 0,
      pagePoint: { x: 30, y: 25 },
      clientPoint: { x: 30, y: 25 },
      shiftKey: false
    }

    for (let click = 0; click < 3; click += 1) {
      await act(async () => {
        controller.handlePreviewPageDragStart(pointerPoint)
        await controller.handlePreviewPageDragEnd(pointerPoint)
        await new Promise((resolve) => window.setTimeout(resolve, 0))
      })
    }
    await act(async () => {
      controller.handlePreviewPageDoubleClick({
        pageIndex: pointerPoint.pageIndex,
        pagePoint: pointerPoint.pagePoint
      })
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    })

    expect(stateRef.current.selectedSourceRange).toEqual(selectedRange)
    expect(stateRef.current.selectedRenderedSelectionBoxes).toEqual([])
    expect(requestActivation).toHaveBeenCalledWith(null)
  })

  test('keeps ordinary text double click as word selection without activation', async () => {
    const state = renderedState('alpha beta')
    const hitRange = sourceRange(state, 2, 2)
    const stateRef = { current: state }
    const requestActivation = vi.fn()
    const controller = await renderController({
      stateRef,
      documentIntelligence: provider({
        range: hitRange,
        target: {
          kind: 'text',
          range: hitRange,
          textEditRange: sourceRange(state, 0, 'alpha beta'.length)
        }
      }),
      requestActivation
    })

    await act(async () => {
      controller.handlePreviewPageDoubleClick({
        pageIndex: 0,
        pagePoint: { x: 20, y: 30 }
      })
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    })

    expect(stateRef.current.selectedSourceRange).toEqual(sourceRange(state, 0, 5))
    expect(requestActivation).toHaveBeenCalledWith(null)
  })

  test('ignores the pending point resolution that precedes a double click', async () => {
    const state = renderedState('#rect[Text]')
    const hitRange = sourceRange(state, 3, 3)
    const structureRange = sourceRange(state, 0, '#rect[Text]'.length)
    const stateRef = { current: state }
    const requestActivation = vi.fn()
    let resolveFirstHit!: (result: {
      hitRange: SourceRange
      target: DocumentTarget
    }) => void
    const pointTarget = {
      hitRange,
      target: { kind: 'visibleStructure' as const, range: structureRange }
    }
    const documentTargetForHit = vi.fn()
      .mockImplementationOnce(() => new Promise<{
        hitRange: SourceRange
        target: DocumentTarget
      }>((resolve) => {
        resolveFirstHit = resolve
      }))
      .mockResolvedValueOnce(pointTarget)
    const documentTargetForSourceOffset = vi.fn()
    const controller = await renderController({
      stateRef,
      documentIntelligence: {
        documentTargetForHit,
        documentTargetForSourceOffset
      } as unknown as TylinaApi['documentIntelligence'],
      requestActivation
    })

    await act(async () => {
      controller.handlePreviewPagePoint({
        pageIndex: 0,
        pagePoint: { x: 20, y: 30 }
      })
      controller.handlePreviewPageDoubleClick({
        pageIndex: 0,
        pagePoint: { x: 20, y: 30 }
      })
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(stateRef.current.selectedSourceRange).toEqual(structureRange)

    await act(async () => {
      resolveFirstHit(pointTarget)
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(stateRef.current.selectedSourceRange).toEqual(structureRange)
    expect(documentTargetForHit).toHaveBeenCalledTimes(2)
    expect(documentTargetForSourceOffset).not.toHaveBeenCalled()
    expect(requestActivation).toHaveBeenCalledTimes(1)
    expect(requestActivation).toHaveBeenCalledWith(structureRange)
  })

  test('cancels an earlier activation intent when the latest double click fails', async () => {
    const state = renderedState('#rect[Text]')
    const stateRef = { current: state }
    const requestActivation = vi.fn()
    const controller = await renderController({
      stateRef,
      documentIntelligence: {
        documentTargetForHit: vi.fn().mockRejectedValue(new Error('mapping failed')),
        documentTargetForSourceOffset: vi.fn()
      } as unknown as TylinaApi['documentIntelligence'],
      requestActivation
    })

    await act(async () => {
      controller.handlePreviewPageDoubleClick({
        pageIndex: 0,
        pagePoint: { x: 20, y: 30 }
      })
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(requestActivation).toHaveBeenCalledWith(null)
  })
})

async function renderController({
  stateRef,
  documentIntelligence,
  requestActivation,
  noteTarget = vi.fn()
}: {
  stateRef: { current: EditorState }
  documentIntelligence: TylinaApi['documentIntelligence']
  requestActivation(range: SourceRange | null): void
  noteTarget?(target: DocumentTarget | null): void
}): Promise<DocumentPageInteractions> {
  let controller: DocumentPageInteractions | null = null
  root = createRoot(document.createElement('div'))
  await act(async () => {
    root?.render(
      <Harness
        stateRef={stateRef}
        documentIntelligence={documentIntelligence}
        requestActivation={requestActivation}
        noteTarget={noteTarget}
        onController={(value) => {
          controller = value
        }}
      />
    )
  })
  if (!controller) throw new Error('page interaction controller did not render')
  return controller
}

function Harness({
  stateRef,
  documentIntelligence,
  requestActivation,
  noteTarget,
  onController
}: {
  stateRef: { current: EditorState }
  documentIntelligence: TylinaApi['documentIntelligence']
  requestActivation(range: SourceRange | null): void
  noteTarget(target: DocumentTarget | null): void
  onController(controller: DocumentPageInteractions): void
}): null {
  const sourceLensDraftRef = useRef(null)
  onController(useDocumentPageInteractions({
    documentIntelligence,
    editorStateRef: stateRef,
    setEditorState(update) {
      stateRef.current = typeof update === 'function' ? update(stateRef.current) : update
    },
    sourceLensDraftRef,
    onDocumentTargetResolved: noteTarget,
    onRequestDocumentSelectionActivation: requestActivation
  }))
  return null
}

function provider({
  range,
  target
}: {
  range: SourceRange
  target: DocumentTarget | null
}): TylinaApi['documentIntelligence'] {
  return {
    documentTargetForHit: vi.fn().mockResolvedValue(
      target ? { hitRange: range, target } : null
    ),
    documentTargetForSourceOffset: vi.fn()
  } as unknown as TylinaApi['documentIntelligence']
}

function renderedState(source: string): EditorState {
  return applyRenderedSvgPages(createInitialEditorState(source), [{
    pageIndex: 0,
    pageSize: { width: 100, height: 100 },
    svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
  }])
}

function sourceRange(state: EditorState, start: number, end: number): SourceRange {
  const filePath = state.workspace.mainFilePath
  return {
    filePath,
    start: { path: filePath, offset: start, line: 0, column: start },
    end: { path: filePath, offset: end, line: 0, column: end }
  }
}
