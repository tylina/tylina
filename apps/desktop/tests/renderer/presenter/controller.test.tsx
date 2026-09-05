// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, test, vi } from 'vitest'
import type { PresenterApi, PresenterState } from '@tylina/editor-host/presenter'
import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import { createInitialEditorState } from '../../../../../packages/editor/src/editor/state'
import type { MonacoWorkspaceSourceRepository } from '../../../../../packages/editor/src/editor/source-repository/monaco-workspace-source-repository'
import type { SourceEditorLanguageServiceSession } from '../../../../../packages/editor/src/source-editor/language-service/session'
import { usePresenterController, type PresenterController } from '../../../../../packages/editor/src/presenter/use-presenter-controller'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const roots: ReturnType<typeof createRoot>[] = []
afterEach(() => { act(() => roots.splice(0).forEach((root) => root.unmount())) })

async function harness() {
  const state = createInitialEditorState('Original presentation.')
  const filePath = state.workspace.mainFilePath
  const snapshot = { id: 'presenter', rootPath: state.workspace.rootPath, mainFilePath: filePath, revision: 0,
    files: new Map([[filePath, { path: filePath, version: 0, modelVersion: 1, text: { getText: () => 'Original presentation.' } }]]),
    resources: new Map() }
  let finishCompile!: (pages: unknown[]) => void
  const compileToSvgPages = vi.fn(() => new Promise((resolve) => { finishCompile = resolve }))
  const cancel = vi.fn()
  const prepare = vi.fn(() => ({ cancel }))
  const presenterState: PresenterState = { sessionId: 'session', currentPage: 0, pageCount: 1, startedAt: 0, audienceFullscreen: false }
  const start = vi.fn(async () => presenterState)
  const stop = vi.fn(async () => undefined)
  const api: PresenterApi = { prepare, start, stop, command: vi.fn(), onShow: () => () => {}, onState: () => () => {} }
  let controller!: PresenterController
  const root = createRoot(document.createElement('div'))
  roots.push(root)
  const languageServiceSession = { exportDocument: vi.fn(async () => ({ data: btoa('{"pages":[]}') })) } as unknown as SourceEditorLanguageServiceSession
  const sourceRepository = () => ({ getSnapshot: () => snapshot }) as unknown as MonacoWorkspaceSourceRepository
  function Harness() {
    controller = usePresenterController({ api, documentIntelligence: { compileToSvgPages } as unknown as TylinaApi['documentIntelligence'],
      exportApi: undefined, languageServiceSession, editorStateRef: { current: state }, sourceRepository,
      hasTransientEditor: () => false, locale: 'en' })
    return null
  }
  await act(async () => root.render(<Harness />))
  return { controller: () => controller, start, prepare, cancel, stop, compileToSvgPages, finish() {
    finishCompile([{ pageIndex: 0, pageSize: { width: 200, height: 100 }, svg: '<svg xmlns="http://www.w3.org/2000/svg" />' }])
  }, unmount() { root.unmount(); roots.splice(roots.indexOf(root), 1) } }
}

test.each(['cancel', 'unmount'] as const)('reserves the audience before compilation and %s discards a delayed deck', async (action) => {
  const editor = await harness()
  let pending!: Promise<void>
  await act(async () => { pending = editor.controller().start() })
  expect(editor.prepare.mock.invocationCallOrder[0]).toBeLessThan(editor.compileToSvgPages.mock.invocationCallOrder[0])
  await act(async () => { if (action === 'cancel') editor.controller().stop(); else editor.unmount() })
  expect(editor.cancel).toHaveBeenCalled()
  await act(async () => { editor.finish(); await pending })
  expect(editor.start).not.toHaveBeenCalled()
})

test('one start owns one audience and unmount ends an active session', async () => {
  const editor = await harness()
  let pending!: Promise<void>
  await act(async () => { pending = editor.controller().start(); await editor.controller().start() })
  expect(editor.prepare).toHaveBeenCalledOnce()
  await act(async () => { editor.finish(); await pending })
  expect(editor.controller().stage).toBe('active')
  expect(editor.start).toHaveBeenCalledOnce()
  await act(async () => editor.unmount())
  expect(editor.stop).toHaveBeenCalledWith('session')
})
