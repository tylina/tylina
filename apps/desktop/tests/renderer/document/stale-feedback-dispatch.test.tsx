// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test, vi } from 'vitest'
import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import { applyRenderedSvgPages, applySelectedRenderedPositions, applySelectedSourceRange,
  createInitialEditorState, createSourceRangeForSelection, type EditorState } from '../../../../../packages/editor/src/editor/state'
import { useDocumentRenderedFeedbackMapping } from '../../../../../packages/editor/src/document/use-rendered-source-feedback'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

test.each(['selection', 'caret'] as const)('a delayed caret render waits for the current %s snapshot', async (destination) => {
  const source = 'Alpha beta'
  const compiled = applyRenderedSvgPages(createInitialEditorState(source), [{ pageIndex: 0,
    pageSize: { width: 100, height: 100 }, svg: '<svg xmlns="http://www.w3.org/2000/svg" />' }])
  const range = (start: number, end: number) => createSourceRangeForSelection({ source,
    mainFilePath: compiled.workspace.mainFilePath, selection: { start, end } })!
  const caretRange = range(0, 0), selection = range(0, 5)
  const position = { pageIndex: 0, x: 10, y: 20, height: 12, kind: 'text' as const }
  const rendered = applySelectedRenderedPositions(applySelectedSourceRange(compiled, caretRange), [position])
  // Pointer ownership updates this ref synchronously, before React publishes the new range.
  const stateRef = { current: applySelectedSourceRange(rendered, selection) }
  const preferenceRef = { current: { workspaceRootPath: compiled.workspace.rootPath,
    filePath: caretRange.filePath, offset: 0, pageIndex: 0, pagePoint: { x: 11, y: 20 },
    renderGeneration: compiled.workspace.renderGeneration, sourceRevision: compiled.workspace.sourceRevision } }
  const preference = preferenceRef.current
  const box = { pageIndex: 0, x: 10, y: 20, width: 30, height: 12 }
  const api = {
    documentTargetForSourceOffset: vi.fn().mockResolvedValue({ kind: 'text', range: caretRange }),
    renderedPositionsForSourceOffset: vi.fn().mockResolvedValue([position]),
    renderedSelectionBoxesForSourceRange: vi.fn().mockResolvedValue([box])
  }
  const publish = vi.fn()
  function Harness({ state }: { state: EditorState }) {
    useDocumentRenderedFeedbackMapping({ documentIntelligence: api as unknown as TylinaApi['documentIntelligence'],
      editorState: state, editorStateRef: stateRef, setEditorState: publish,
      renderedPositionPreferenceRef: preferenceRef, onDocumentFeedbackTarget: () => undefined })
    return null
  }
  const root = createRoot(document.createElement('div'))
  try {
    await act(async () => { root.render(<Harness state={rendered} />) })
    expect(api.documentTargetForSourceOffset).not.toHaveBeenCalled()
    expect(api.renderedPositionsForSourceOffset).not.toHaveBeenCalled()
    expect(api.renderedSelectionBoxesForSourceRange).not.toHaveBeenCalled()
    expect(preferenceRef.current).toBe(preference)
    expect(stateRef.current.selectedSourceRange).toEqual(selection)
    if (destination === 'caret') stateRef.current = rendered
    await act(async () => { root.render(<Harness state={stateRef.current} />) })
    if (destination === 'caret') {
      expect(api.renderedPositionsForSourceOffset).toHaveBeenCalledOnce()
      expect(api.renderedSelectionBoxesForSourceRange).not.toHaveBeenCalled()
      return
    }
    expect(api.renderedSelectionBoxesForSourceRange).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      filePath: selection.filePath, startOffset: 0, endOffset: 5
    }))
    expect(api.renderedPositionsForSourceOffset).not.toHaveBeenCalled()
  } finally { act(() => root.unmount()) }
})
