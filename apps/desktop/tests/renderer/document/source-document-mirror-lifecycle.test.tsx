// @vitest-environment happy-dom
import { act, useLayoutEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, test, vi } from 'vitest'
import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import { applyRenderedSvgPages, createInitialEditorState, switchEditorWorkspaceMainFile, type EditorState } from '../../../../../packages/editor/src/editor/state'
import { useSourceDocumentMirrorFeedback } from '../../../../../packages/editor/src/document/source-document-mirror'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
let root: ReturnType<typeof createRoot> | undefined
afterEach(() => { act(() => root?.unmount()); root = undefined; document.body.replaceChildren() })

test.each(['main', 'source'])('switching the %s file never displays the previous mirror, even during its first layout', async (surface) => {
  const rendered = applyRenderedSvgPages(createInitialEditorState('Alpha'), [{
    pageIndex: 0, pageSize: { width: 595, height: 842 }, svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
  }])
  const initial: EditorState = { ...rendered, mode: 'split', activeEditingSurface: 'source' }
  const position = { pageIndex: 2, x: 42, y: 640, height: 16, kind: 'text' as const }
  const provider = { renderedPositionsForSourceOffset: vi.fn(async () => [position]),
    renderedSelectionBoxesForSourceRange: vi.fn() } as unknown as TylinaApi['documentIntelligence']
  let mirror!: ReturnType<typeof useSourceDocumentMirrorFeedback>
  const layouts: number[] = []
  function Surface({ state }: { state: EditorState }) {
    mirror = useSourceDocumentMirrorFeedback({ editorState: state, documentIntelligence: provider })
    useLayoutEffect(() => { layouts.push(mirror.feedback.positions.length) })
    return null
  }
  const container = document.createElement('div'); document.body.append(container); root = createRoot(container)
  await act(async () => { root!.render(<Surface state={initial} />) })
  await act(async () => { mirror.recordSourceSelection(initial.workspace.mainFilePath, 'Alpha', { start: 5, end: 5 }) })
  expect(mirror.feedback.positions).toEqual([position])
  const nextFile = initial.workspace.mainFilePath + '.next.typ'
  const withFile = { ...initial, workspace: { ...initial.workspace,
    files: { ...initial.workspace.files, [nextFile]: { path: nextFile, contents: 'Beta' } }
  } }
  const next = surface === 'main' ? { ...switchEditorWorkspaceMainFile(withFile, nextFile), compileStatus: 'compiling' as const }
    : { ...withFile, activeSourceFilePath: nextFile }
  layouts.length = 0
  await act(async () => { root!.render(<Surface state={next} />) })
  expect(layouts.length).toBeGreaterThan(0)
  expect(layouts.every((count) => count === 0)).toBe(true)
  expect(mirror.revealKey).toBeNull()
  layouts.length = 0
  await act(async () => { root!.render(<Surface state={initial} />) })
  expect(layouts.every((count) => count === 0)).toBe(true)
  expect(mirror.revealKey).toBeNull()
})

test('a burst of Source selections resolves only the latest visual projection', async () => {
  const source = 'Selection '.repeat(20)
  const rendered = applyRenderedSvgPages(createInitialEditorState(source), [{
    pageIndex: 0, pageSize: { width: 595, height: 842 }, svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
  }])
  const state: EditorState = { ...rendered, mode: 'split', activeEditingSurface: 'source' }
  const position = { pageIndex: 0, x: 42, y: 80, height: 16, kind: 'text' as const }
  const resolve = vi.fn(async () => [position])
  const provider = { renderedPositionsForSourceOffset: resolve,
    renderedSelectionBoxesForSourceRange: vi.fn() } as unknown as TylinaApi['documentIntelligence']
  let mirror!: ReturnType<typeof useSourceDocumentMirrorFeedback>
  function Surface() {
    mirror = useSourceDocumentMirrorFeedback({ editorState: state, documentIntelligence: provider })
    return null
  }
  const container = document.createElement('div'); document.body.append(container); root = createRoot(container)
  await act(async () => { root!.render(<Surface />) })
  await act(async () => {
    for (let offset = 0; offset < 100; offset++) {
      mirror.recordSourceSelection(state.workspace.mainFilePath, source, { start: offset, end: offset })
    }
  })
  expect(resolve).toHaveBeenCalledTimes(1)
  expect(mirror.feedback.positions).toEqual([position])
  expect(resolve.mock.calls[0]).toEqual(expect.arrayContaining([expect.objectContaining({ offset: 99 })]))
})
