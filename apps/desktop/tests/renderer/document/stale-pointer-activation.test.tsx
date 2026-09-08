// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test, vi } from 'vitest'
import type { DocumentHitTarget } from '@tylina/document-intelligence'
import { applyRenderedSvgPages, createInitialEditorState } from '../../../../../packages/editor/src/editor/state'
import { useDocumentPageInteractions, type DocumentPageInteractions } from '../../../../../packages/editor/src/document/page-interactions'
import { DocumentCommandQueue } from '../../../../../packages/editor/src/document/document-command-queue'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
for (const inputBarrier of [false, true]) test(`late double-click activation respects subsequent pointer and input ownership: ${inputBarrier}`, async () => {
  const state = { current: applyRenderedSvgPages(createInitialEditorState('#rect[]\n\nBody'), [
    { pageIndex: 0, pageSize: { width: 100, height: 100 }, svg: '<svg xmlns="http://www.w3.org/2000/svg" />' }
  ]) }
  const path = state.current.workspace.mainFilePath
  const range = (start: number, end: number) => ({ filePath: path,
    start: { path, offset: start, line: 0, column: start }, end: { path, offset: end, line: 0, column: end } })
  const scheduled: Array<() => void> = [], queue = new DocumentCommandQueue((action) => scheduled.push(action))
  let resolve!: (value: DocumentHitTarget) => void, interactions!: DocumentPageInteractions
  const pending = new Promise<DocumentHitTarget>((yes) => { resolve = yes })
  const provider = { documentTargetForHit: vi.fn().mockReturnValueOnce(pending).mockResolvedValue({
    hitRange: range(10, 10), target: { kind: 'text', range: range(10, 10) }
  }), resolveSourceRangeForHit: vi.fn(), documentLinkTargetForHit: vi.fn(), documentTargetForSourceOffset: vi.fn() }
  const activate = vi.fn(), selectedAtInput: unknown[] = []
  function Harness() {
    interactions = useDocumentPageInteractions({ commandQueue: queue, documentIntelligence: provider,
      editorStateRef: state, setEditorState(update) { state.current = typeof update === 'function' ? update(state.current) : update },
      sourceLensDraftRef: { current: null }, onRequestDocumentSelectionActivation: activate })
    return null
  }
  const root = createRoot(document.createElement('div'))
  try {
    await act(async () => root.render(<Harness />))
    await act(async () => {
      interactions.handlePreviewPageDoubleClick({ pageIndex: 0, pagePoint: { x: 10, y: 10 } })
      if (inputBarrier) queue.enqueue((settled) => { selectedAtInput.push(state.current.selectedSourceRange); settled() })
      interactions.handlePreviewPagePoint({ pageIndex: 0, pagePoint: { x: 80, y: 10 } })
      resolve({ hitRange: range(0, 7), target: { kind: 'visibleStructure', range: range(0, 7) } })
      for (let i = 0; i < 50; i++) { scheduled.shift()?.(); await Promise.resolve() }
    })
    expect(activate.mock.calls.filter(([value]) => value !== null)).toEqual(inputBarrier ? [[range(0, 7)]] : [])
    expect(selectedAtInput).toEqual(inputBarrier ? [range(0, 7)] : [])
    expect(state.current.selectedSourceRange).toEqual(range(10, 10))
    expect(queue.isPending()).toBe(false)
  } finally { await act(async () => root.unmount()) }
})
