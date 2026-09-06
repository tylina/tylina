// @vitest-environment happy-dom

import { act, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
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

describe('Document page pointer selection', () => {
  test('absorbs a provider structure when a drag crosses into its inner text', async () => {
    const source = 'Alpha #box[Beta] Omega'
    const state = renderState(createInitialEditorState(source))
    const structureStart = source.indexOf('#box')
    const structureEnd = source.indexOf(' Omega')
    const anchorRange = sourceRange(state, 0, 0)
    const innerTextRange = sourceRange(
      state,
      source.indexOf('Beta') + 1,
      source.indexOf('Beta') + 2
    )
    const structureRange = sourceRange(state, structureStart, structureEnd)
    const documentTargetForSourceOffset = vi.fn().mockResolvedValue({
      kind: 'visibleStructure',
      range: structureRange
    })
    const stateRef = { current: state }
    const controllerRef: { current: DocumentPageInteractions | null } = { current: null }

    await renderHarness({
      stateRef,
      documentIntelligence: {
        resolveSourceRangeForHit: vi.fn().mockImplementation((request) =>
          Promise.resolve(request.hit.pagePoint.x < 50 ? anchorRange : innerTextRange)
        ),
        documentTargetForSourceOffset
      } as unknown as TylinaApi['documentIntelligence'],
      controllerRef
    })

    await act(async () => {
      controllerRef.current?.handlePreviewPageDragStart(dragPoint(10))
      controllerRef.current?.handlePreviewPageDragMove(dragPoint(90))
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    })

    expect(documentTargetForSourceOffset).not.toHaveBeenCalled()
    expect(stateRef.current.selectedSourceRange).toEqual(
      sourceRange(state, 0, innerTextRange.end.offset)
    )

    await act(async () => {
      await controllerRef.current?.handlePreviewPageDragEnd(dragPoint(90))
    })

    expect(documentTargetForSourceOffset).toHaveBeenCalledWith(expect.objectContaining({
      filePath: state.workspace.mainFilePath,
      offset: innerTextRange.end.offset,
      context: {
        selectedStartOffset: 0,
        selectedEndOffset: 0,
        originStartOffset: 0,
        originEndOffset: 0,
        direction: 'right',
        intent: 'select'
      }
    }))
    expect(stateRef.current.selectedSourceRange).toEqual(
      sourceRange(state, 0, structureEnd)
    )
    expect(stateRef.current.documentSelectionAnchorOffset).toBe(0)
    expect(stateRef.current.documentSelectionFocusOffset).toBe(structureEnd)
  })

  test('uses the same provider-owned atomic selection for Shift+Click', async () => {
    const source = 'Alpha #box[Beta] Omega'
    const rendered = renderState(createInitialEditorState(source))
    const initialCaret = sourceRange(rendered, 0, 0)
    const state = applySelectedSourceRange(rendered, initialCaret)
    const innerTextRange = sourceRange(
      state,
      source.indexOf('Beta') + 1,
      source.indexOf('Beta') + 2
    )
    const structureRange = sourceRange(
      state,
      source.indexOf('#box'),
      source.indexOf(' Omega')
    )
    const documentTargetForSourceOffset = vi.fn().mockResolvedValue({
      kind: 'visibleStructure',
      range: structureRange
    })
    const stateRef = { current: state }
    const controllerRef: { current: DocumentPageInteractions | null } = { current: null }

    await renderHarness({
      stateRef,
      documentIntelligence: {
        resolveSourceRangeForHit: vi.fn().mockResolvedValue(innerTextRange),
        documentTargetForSourceOffset
      } as unknown as TylinaApi['documentIntelligence'],
      controllerRef
    })

    await act(async () => {
      const point = { ...dragPoint(90), shiftKey: true }
      controllerRef.current?.handlePreviewPageDragStart(point)
      await controllerRef.current?.handlePreviewPageDragEnd(point)
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    })

    expect(documentTargetForSourceOffset).toHaveBeenCalledWith(expect.objectContaining({
      offset: innerTextRange.end.offset,
      context: expect.objectContaining({
        selectedStartOffset: 0,
        selectedEndOffset: 0,
        direction: 'right',
        intent: 'select'
      })
    }))
    expect(stateRef.current.selectedSourceRange).toEqual(
      sourceRange(state, 0, structureRange.end.offset)
    )
  })

  test('keeps a crossed structure atomic during a backward drag', async () => {
    const source = 'Alpha #box[Beta] Omega'
    const state = renderState(createInitialEditorState(source))
    const structureStart = source.indexOf('#box')
    const anchorRange = sourceRange(state, source.length, source.length)
    const innerTextRange = sourceRange(
      state,
      source.indexOf('Beta') + 1,
      source.indexOf('Beta') + 2
    )
    const structureRange = sourceRange(
      state,
      structureStart,
      source.indexOf(' Omega')
    )
    const stateRef = { current: state }
    const controllerRef: { current: DocumentPageInteractions | null } = { current: null }

    await renderHarness({
      stateRef,
      documentIntelligence: {
        resolveSourceRangeForHit: vi.fn().mockImplementation((request) =>
          Promise.resolve(request.hit.pagePoint.x > 50 ? anchorRange : innerTextRange)
        ),
        documentTargetForSourceOffset: vi.fn().mockResolvedValue({
          kind: 'visibleStructure',
          range: structureRange
        })
      } as unknown as TylinaApi['documentIntelligence'],
      controllerRef
    })

    await act(async () => {
      controllerRef.current?.handlePreviewPageDragStart(dragPoint(90))
      controllerRef.current?.handlePreviewPageDragMove(dragPoint(10))
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    })

    expect(stateRef.current.selectedSourceRange).toEqual(
      sourceRange(state, innerTextRange.start.offset, source.length)
    )

    await act(async () => {
      await controllerRef.current?.handlePreviewPageDragEnd(dragPoint(10))
    })

    expect(stateRef.current.selectedSourceRange).toEqual(
      sourceRange(state, structureStart, source.length)
    )
    expect(stateRef.current.documentSelectionAnchorOffset).toBe(source.length)
    expect(stateRef.current.documentSelectionFocusOffset).toBe(structureStart)
  })

  test('runs semantic target resolution only once when a paced drag settles', async () => {
    const source = 'Alpha Omega Delta'
    const state = renderState(createInitialEditorState(source))
    const documentTargetForSourceOffset = vi.fn().mockImplementation((request) =>
      Promise.resolve({
        kind: 'text' as const,
        range: sourceRange(state, request.offset, request.offset)
      })
    )
    const stateRef = { current: state }
    const controllerRef: { current: DocumentPageInteractions | null } = { current: null }

    await renderHarness({
      stateRef,
      documentIntelligence: {
        resolveSourceRangeForHit: vi.fn().mockImplementation((request) =>
          Promise.resolve(sourceRange(
            state,
            Math.round(request.hit.pagePoint.x / 10),
            Math.round(request.hit.pagePoint.x / 10)
          ))
        ),
        documentTargetForSourceOffset
      } as unknown as TylinaApi['documentIntelligence'],
      controllerRef
    })

    await act(async () => {
      controllerRef.current?.handlePreviewPageDragStart(dragPoint(10))
      for (const x of [30, 50, 70, 90]) {
        controllerRef.current?.handlePreviewPageDragMove(dragPoint(x))
        await new Promise((resolve) => window.setTimeout(resolve, 0))
      }
    })

    expect(documentTargetForSourceOffset).not.toHaveBeenCalled()
    const settledBox = { pageIndex: 0, x: 10, y: 20, width: 80, height: 14 }
    stateRef.current = applySelectedRenderedSelectionBoxes(
      stateRef.current,
      [settledBox]
    )

    await act(async () => {
      await controllerRef.current?.handlePreviewPageDragEnd(dragPoint(90))
    })

    expect(documentTargetForSourceOffset).toHaveBeenCalledOnce()
    expect(stateRef.current.selectedRenderedSelectionBoxes).toEqual([settledBox])
  })

  test('does not apply a late Shift+Click target over a newer selection', async () => {
    const source = 'Alpha #box[Beta] Omega'
    const rendered = renderState(createInitialEditorState(source))
    const initial = applySelectedSourceRange(rendered, sourceRange(rendered, 0, 0))
    const focusRange = sourceRange(
      initial,
      source.indexOf('Beta'),
      source.indexOf('Beta') + 1
    )
    const structureRange = sourceRange(
      initial,
      source.indexOf('#box'),
      source.indexOf(' Omega')
    )
    let resolveTarget!: (target: {
      kind: 'visibleStructure'
      range: ReturnType<typeof sourceRange>
    }) => void
    const pendingTarget = new Promise<{
      kind: 'visibleStructure'
      range: ReturnType<typeof sourceRange>
    }>((resolve) => {
      resolveTarget = resolve
    })
    const stateRef = { current: initial }
    const controllerRef: { current: DocumentPageInteractions | null } = { current: null }

    await renderHarness({
      stateRef,
      documentIntelligence: {
        resolveSourceRangeForHit: vi.fn().mockResolvedValue(focusRange),
        documentTargetForSourceOffset: vi.fn(() => pendingTarget)
      } as unknown as TylinaApi['documentIntelligence'],
      controllerRef
    })

    let pendingFinish: Promise<void> | undefined
    await act(async () => {
      const point = { ...dragPoint(90), shiftKey: true }
      controllerRef.current?.handlePreviewPageDragStart(point)
      pendingFinish = controllerRef.current?.handlePreviewPageDragEnd(point)
      await Promise.resolve()
    })
    const newerSelection = sourceRange(initial, source.length, source.length)
    stateRef.current = applySelectedSourceRange(stateRef.current, newerSelection)

    await act(async () => {
      resolveTarget({ kind: 'visibleStructure', range: structureRange })
      await pendingFinish
    })

    expect(stateRef.current.selectedSourceRange).toEqual(newerSelection)
  })

  test('does not let a late drag finish close a newer drag window', async () => {
    const source = 'Alpha Omega Delta'
    const state = renderState(createInitialEditorState(source))
    const oldAnchor = createDeferredRange()
    const oldFocus = createDeferredRange()
    const stateRef = { current: state }
    const controllerRef: { current: DocumentPageInteractions | null } = { current: null }

    await renderHarness({
      stateRef,
      documentIntelligence: {
        resolveSourceRangeForHit: vi.fn().mockImplementation((request) => {
          const x = request.hit.pagePoint.x
          if (x === 10) return oldAnchor.promise
          if (x === 90) return oldFocus.promise
          return Promise.resolve(sourceRange(state, x < 50 ? 1 : 12, x < 50 ? 1 : 12))
        }),
        documentTargetForSourceOffset: vi.fn().mockImplementation((request) =>
          Promise.resolve({
            kind: 'text',
            range: sourceRange(state, request.offset, request.offset)
          })
        )
      } as unknown as TylinaApi['documentIntelligence'],
      controllerRef
    })

    let oldFinish: Promise<void> | undefined
    await act(async () => {
      controllerRef.current?.handlePreviewPageDragStart(dragPoint(10))
      oldFinish = controllerRef.current?.handlePreviewPageDragEnd(dragPoint(90))
      await Promise.resolve()
      controllerRef.current?.handlePreviewPageDragStart(dragPoint(20))
      controllerRef.current?.handlePreviewPageDragMove(dragPoint(80))
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(controllerRef.current?.isDocumentDragSelectionActive).toBe(true)

    await act(async () => {
      oldAnchor.resolve(sourceRange(state, 0, 0))
      oldFocus.resolve(sourceRange(state, 5, 5))
      await oldFinish
    })

    expect(controllerRef.current?.isDocumentDragSelectionActive).toBe(true)
    act(() => controllerRef.current?.handlePreviewPageDragCancel())
  })
})

async function renderHarness({
  stateRef,
  documentIntelligence,
  controllerRef
}: {
  stateRef: { current: EditorState }
  documentIntelligence: TylinaApi['documentIntelligence']
  controllerRef: { current: DocumentPageInteractions | null }
}): Promise<void> {
  const container = document.createElement('div')
  root = createRoot(container)
  await act(async () => {
    root?.render(
      <PageInteractionHarness
        stateRef={stateRef}
        documentIntelligence={documentIntelligence}
        onController={(controller) => {
          controllerRef.current = controller
        }}
      />
    )
  })
}

function PageInteractionHarness({
  stateRef,
  documentIntelligence,
  onController
}: {
  stateRef: { current: EditorState }
  documentIntelligence: TylinaApi['documentIntelligence']
  onController(controller: DocumentPageInteractions): void
}): null {
  const sourceLensDraftRef = useRef(null)
  const controller = useDocumentPageInteractions({
    documentIntelligence,
    editorStateRef: stateRef,
    setEditorState(update) {
      stateRef.current = typeof update === 'function' ? update(stateRef.current) : update
    },
    sourceLensDraftRef
  })
  onController(controller)
  return null
}

function renderState(state: EditorState): EditorState {
  return applyRenderedSvgPages(state, [{
    pageIndex: 0,
    pageSize: { width: 100, height: 100 },
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" />'
  }])
}

function sourceRange(state: EditorState, start: number, end: number) {
  const filePath = state.workspace.mainFilePath
  return {
    filePath,
    start: { path: filePath, offset: start, line: 0, column: start },
    end: { path: filePath, offset: end, line: 0, column: end }
  }
}

function dragPoint(x: number) {
  return {
    pageIndex: 0,
    pagePoint: { x, y: 20 },
    clientPoint: { x, y: 20 },
    shiftKey: false
  }
}

function createDeferredRange(): {
  promise: Promise<ReturnType<typeof sourceRange>>
  resolve(range: ReturnType<typeof sourceRange>): void
} {
  let resolve!: (range: ReturnType<typeof sourceRange>) => void
  const promise = new Promise<ReturnType<typeof sourceRange>>((next) => {
    resolve = next
  })
  return { promise, resolve }
}
