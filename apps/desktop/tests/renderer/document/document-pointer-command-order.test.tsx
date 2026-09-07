// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test, vi } from 'vitest'
import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import { applyRenderedSvgPages, canAcceptDocumentInput, createInitialEditorState } from '../../../../../packages/editor/src/editor/state'
import { DocumentCommandQueue } from '../../../../../packages/editor/src/document/document-command-queue'
import type { DocumentPageInteractions } from '../../../../../packages/editor/src/document/page-interactions'
import { PageInteractionHarness } from './page-interaction-test-harness'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

for (const firstOffset of [2, 4]) test(`pending position at ${firstOffset} retains each gesture anchor before queued input`, async () => {
  const stateRef = { current: applyRenderedSvgPages(createInitialEditorState('alpha beta'), [{ pageIndex: 0,
    pageSize: { width: 100, height: 100 }, svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" />' }]) }
  const path = stateRef.current.workspace.mainFilePath
  const range = (offset: number) => ({ filePath: path,
    start: { path, offset, line: 0, column: offset }, end: { path, offset, line: 0, column: offset } })
  const point = (offset: number) => ({ pageIndex: 0, pagePoint: { x: offset, y: 16 },
    clientPoint: { x: offset, y: 16 }, shiftKey: false })
  const queue = new DocumentCommandQueue((action) => queueMicrotask(action))
  let resolveFirst!: () => void
  const first = new Promise<void>((resolve) => { resolveFirst = resolve })
  const provider = { documentTargetForHit: vi.fn(async (request) => {
    const offset = request.hit.pagePoint.x
    if (offset === firstOffset) await first
    return { hitRange: range(offset), target: { kind: 'text', range: range(offset) } }
  }) } as unknown as TylinaApi['documentIntelligence']
  const container = document.createElement('div'), root = createRoot(container)
  let controller!: DocumentPageInteractions
  try {
    await act(async () => root.render(<PageInteractionHarness stateRef={stateRef} commandQueue={queue}
      documentIntelligence={provider} onController={(value) => { controller = value }} />))
    let firstInput!: Promise<void>, secondInput!: Promise<void>, thirdInput!: Promise<void>
    const offsets: Array<number | undefined> = []
    act(() => {
      controller.handlePreviewPageDragStart(point(firstOffset))
      void controller.handlePreviewPageDragEnd(point(firstOffset))
      firstInput = queue.run(() => { offsets.push(stateRef.current.selectedSourceRange?.start.offset) })
      controller.handlePreviewPageDragStart(point(7))
      void controller.handlePreviewPageDragEnd(point(7))
      secondInput = queue.run(() => { offsets.push(stateRef.current.selectedSourceRange?.start.offset) })
      controller.handlePreviewPageDragStart(point(8))
      void controller.handlePreviewPageDragEnd(point(8))
      thirdInput = queue.run(() => { offsets.push(stateRef.current.selectedSourceRange?.start.offset) })
    })
    expect(offsets).toEqual([])
    expect(canAcceptDocumentInput({ state: stateRef.current, hasDocumentIntelligence: true,
      hasCanonicalSelection: false, hasPendingDocumentCommand: queue.isPending() })).toBe(true)
    await act(async () => { resolveFirst(); await Promise.all([firstInput, secondInput, thirdInput]) })
    expect(offsets).toEqual([firstOffset, 7, 8])
    expect(queue.isPending()).toBe(false)
  } finally { act(() => root.unmount()) }
})
