// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, test, vi } from 'vitest'
import { EngineOperationCancelled } from '@tylina/document-intelligence/protocol'
import type { PresenterApi, PresenterState } from '@tylina/editor-host/presenter'
import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import { createInitialEditorState } from '../../../../../packages/editor/src/editor/state'
import type { MonacoWorkspaceSourceRepository } from '../../../../../packages/editor/src/editor/source-repository/monaco-workspace-source-repository'
import type { SourceEditorLanguageServiceSession } from '../../../../../packages/editor/src/source-editor/language-service/session'
import { usePresenterController, type PresenterController } from '../../../../../packages/editor/src/presenter/use-presenter-controller'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const roots: ReturnType<typeof createRoot>[] = []
afterEach(() => { act(() => roots.splice(0).forEach((root) => root.unmount())) })

async function harness(browser = false) {
  const state = createInitialEditorState('Original presentation.')
  const filePath = state.workspace.mainFilePath
  const snapshot = { id: 'presenter', rootPath: state.workspace.rootPath, mainFilePath: filePath, revision: 0,
    files: new Map([[filePath, { path: filePath, version: 0, modelVersion: 1, text: { getText: () => 'Original presentation.' } }]]),
    resources: new Map() }
  let finishCompile!: (pages: unknown[]) => void
  let rejectCompile!: (error: unknown) => void
  const compileToSvgPages = vi.fn((_request: unknown) => new Promise((resolve, reject) => { finishCompile = resolve; rejectCompile = reject }))
  const cancelRequest = vi.fn(async (_requestId: string) => { rejectCompile(new Error('Compilation cancelled')) })
  const cancel = vi.fn()
  const prepare = vi.fn(() => ({ cancel }))
  const presenterState: PresenterState = { sessionId: 'session', currentPage: 0, pageCount: 1, startedAt: 0, audienceFullscreen: false }
  const start = vi.fn(async () => presenterState)
  const stop = vi.fn(async () => undefined)
  const command = vi.fn<PresenterApi['command']>(async () => presenterState)
  let receiveState: (value: PresenterState | null) => void = () => {}
  const api: PresenterApi = { ...(browser ? { requiresUserActivation: true } : {}), prepare, start, stop, command, onShow: () => () => {}, onState: (handler) => { receiveState = handler; return () => { receiveState = () => {} } } }
  let controller!: PresenterController
  const root = createRoot(document.createElement('div'))
  roots.push(root)
  const languageServiceSession = { exportDocument: vi.fn(async () => ({ data: btoa('[]') })) } as unknown as SourceEditorLanguageServiceSession
  const sourceRepository = () => ({ getSnapshot: () => snapshot }) as unknown as MonacoWorkspaceSourceRepository
  function Harness() {
    controller = usePresenterController({ api, documentIntelligence: { compileToSvgPages, cancelRequest } as unknown as TylinaApi['documentIntelligence'],
      exportApi: undefined, languageServiceSession, editorStateRef: { current: state }, sourceRepository,
      hasTransientEditor: () => false, locale: 'en' })
    return null
  }
  await act(async () => root.render(<Harness />))
  return { controller: () => controller, start, prepare, cancel, stop, command, compileToSvgPages, cancelRequest, languageServiceSession,
    receiveState(value: PresenterState | null) { receiveState(value) },
    changeWorkspace() { state.workspace = { ...state.workspace, rootPath: '/other-workspace' }; root.render(<Harness />) },
    changeMain() { state.workspace = { ...state.workspace, mainFilePath: '/other-main.typ' }; root.render(<Harness />) },
    finish(count = 1) {
    finishCompile(Array.from({ length: count }, (_, pageIndex) => ({ pageIndex, pageSize: { width: 200, height: 100 }, svg: '<svg xmlns="http://www.w3.org/2000/svg" />' })))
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

test('a notes query failure closes preparation, preserves the error and allows an explicit retry', async () => {
  const editor = await harness()
  vi.mocked(editor.languageServiceSession.exportDocument).mockRejectedValueOnce(new Error('Language service stopped unexpectedly'))
  let pending!: Promise<void>
  await act(async () => { pending = editor.controller().start(); await pending })
  expect(editor.cancelRequest).toHaveBeenCalledOnce()
  expect(editor.controller().stage).toBe('error')
  expect(editor.controller().error).toBe('Language service stopped unexpectedly')
  expect(editor.start).not.toHaveBeenCalled()
  expect(editor.cancel).toHaveBeenCalled()
  await act(async () => { pending = editor.controller().start(); editor.finish(); await pending })
  expect(editor.controller().stage).toBe('active')
})

test('cancelling the notes engine ends preparation without opening an audience or showing a failure', async () => {
  const editor = await harness()
  vi.mocked(editor.languageServiceSession.exportDocument).mockRejectedValueOnce(new EngineOperationCancelled())
  await act(async () => { const pending = editor.controller().start(); editor.finish(); await pending })
  expect(editor.controller().stage).toBe('idle')
  expect(editor.controller().error).toBeNull()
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


test.each(['changeWorkspace', 'changeMain'] as const)('%s during preparation releases its audience and discards the old deck', async (change) => {
  const editor = await harness()
  let pending!: Promise<void>
  await act(async () => { pending = editor.controller().start() })
  await act(async () => editor[change]())
  expect(editor.controller().stage).toBe('idle')
  expect(editor.cancel).toHaveBeenCalled()
  await act(async () => { editor.finish(); await pending })
  expect(editor.start).not.toHaveBeenCalled()
})

test('a workspace change ends the active audience session', async () => {
  const editor = await harness()
  let pending!: Promise<void>
  await act(async () => { pending = editor.controller().start() })
  await act(async () => { editor.finish(); await pending })
  await act(async () => editor.changeWorkspace())
  expect(editor.controller().stage).toBe('idle')
  expect(editor.stop).toHaveBeenCalledWith('session')
})

test('an initial navigation failure closes the started audience and allows retry', async () => {
  const editor = await harness()
  editor.command.mockRejectedValueOnce(new Error('Audience disconnected'))
  let pending!: Promise<void>
  await act(async () => { pending = editor.controller().start(1) })
  await act(async () => { editor.finish(2); await pending })
  expect(editor.controller().stage).toBe('error')
  expect(editor.stop).toHaveBeenCalledWith('session')
  await act(async () => { pending = editor.controller().start() })
  await act(async () => { editor.finish(); await pending })
  expect(editor.controller().stage).toBe('active')
  expect(editor.start).toHaveBeenCalledTimes(2)
})


test('navigation failure is handled, closes the session and stays retryable', async () => {
  const editor = await harness()
  let pending!: Promise<void>
  await act(async () => { pending = editor.controller().start() })
  await act(async () => { editor.finish(); await pending })
  editor.command.mockRejectedValueOnce(new Error('Audience unavailable'))
  await act(async () => editor.controller().command({ kind: 'next' }))
  expect(editor.controller().stage).toBe('error')
  expect(editor.controller().error).toBe('Audience unavailable')
  expect(editor.stop).toHaveBeenCalledWith('session')
  await act(async () => { pending = editor.controller().start() })
  await act(async () => { editor.finish(); await pending })
  expect(editor.controller().stage).toBe('active')
})

test('a stopped session cannot be revived by a late host state', async () => {
  const editor = await harness()
  let pending!: Promise<void>
  await act(async () => { pending = editor.controller().start() })
  await act(async () => { editor.finish(); await pending })
  const previous = editor.controller().presenterState!
  await act(async () => editor.controller().stop())
  await act(async () => editor.receiveState(previous))
  expect(editor.controller().stage).toBe('idle')
  await act(async () => { pending = editor.controller().start() })
  expect(editor.prepare).toHaveBeenCalledTimes(2)
  await act(async () => { editor.finish(); await pending })
  expect(editor.controller().stage).toBe('active')
})

test('late navigation failure cannot end a replacement session', async () => {
  const editor = await harness()
  let pending!: Promise<void>
  await act(async () => { pending = editor.controller().start() })
  await act(async () => { editor.finish(); await pending })
  let fail!: (error: Error) => void
  editor.command.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject }))
  await act(async () => editor.controller().command({ kind: 'next' }))
  await act(async () => editor.controller().stop())
  await act(async () => { pending = editor.controller().start() })
  await act(async () => { editor.finish(); await pending })
  await act(async () => fail(new Error('Old audience unavailable')))
  expect(editor.controller().stage).toBe('active')
  expect(editor.stop).toHaveBeenCalledTimes(1)
})


test('an ended host session cannot fall back to the old initial page state', async () => {
  const editor = await harness()
  editor.command.mockResolvedValueOnce(null)
  let pending!: Promise<void>
  await act(async () => { pending = editor.controller().start(1) })
  await act(async () => { editor.finish(2); await pending })
  expect(editor.controller().stage).toBe('error')
  expect(editor.controller().presenterState).toBeNull()
  expect(editor.stop).toHaveBeenCalledWith('session')
})


test('an ended navigation session closes the speaker even without a host event', async () => {
  const editor = await harness()
  let pending!: Promise<void>
  await act(async () => { pending = editor.controller().start() })
  await act(async () => { editor.finish(); await pending })
  editor.command.mockResolvedValueOnce(null)
  await act(async () => editor.controller().command({ kind: 'next' }))
  expect(editor.controller().stage).toBe('idle')
  expect(editor.controller().presenterState).toBeNull()
})


test('switching workspace while initial navigation is pending closes the already started audience', async () => {
  const editor = await harness()
  let fail!: (error: Error) => void
  editor.command.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject }))
  let pending!: Promise<void>
  await act(async () => { pending = editor.controller().start(1) })
  await act(async () => editor.finish(2))
  await act(async () => editor.changeWorkspace())
  await act(async () => { fail(new Error('Previous navigation ended')); await pending })
  expect(editor.stop).toHaveBeenCalledWith('session')
  expect(editor.controller().stage).toBe('idle')
})


test('a browser Agent request waits for an explicit user start, preserves its identity and can be dismissed', async () => {
  const editor = await harness(true)
  let state!: Awaited<ReturnType<PresenterController['control']>>
  await act(async () => { state = await editor.controller().control({ action: 'start', page: 2 }) })
  expect(state.stage).toBe('user-action-required')
  expect(state.operationId).toBeTruthy()
  expect(editor.prepare).not.toHaveBeenCalled()
  expect(editor.compileToSvgPages).not.toHaveBeenCalled()
  const repeated = await editor.controller().control({ action: 'start' })
  expect(repeated.operationId).toBe(state.operationId)
  let pending!: Promise<void>
  await act(async () => { pending = editor.controller().start() })
  await act(async () => { editor.finish(2); await pending })
  expect((await editor.controller().control({ action: 'state' })).operationId).toBe(state.operationId)
  expect(editor.command).toHaveBeenCalledWith({ sessionId: 'session', command: { kind: 'jump', page: 1 } })
  await act(async () => { state = await editor.controller().control({ action: 'stop', operationId: state.operationId! }) })
  expect(state.stage).toBe('idle')
  expect(state.operationId).toBeNull()
})

test('native start reports preparation, cancellation prevents a late window, and stale operation ids cannot stop a replacement', async () => {
  const editor = await harness()
  let first!: Awaited<ReturnType<PresenterController['control']>>
  await act(async () => { first = await editor.controller().control({ action: 'start' }) })
  expect(first.stage).toBe('preparing')
  await act(async () => { await editor.controller().control({ action: 'stop', operationId: first.operationId! }) })
  await act(async () => editor.finish())
  expect(editor.start).not.toHaveBeenCalled()
  let next!: typeof first
  await act(async () => { next = await editor.controller().control({ action: 'start' }) })
  expect(next.operationId).not.toBe(first.operationId)
  await expect(editor.controller().control({ action: 'stop', operationId: first.operationId! })).rejects.toThrow('presentation changed')
  await act(async () => editor.finish())
  expect(editor.controller().stage).toBe('active')
  expect(editor.stop).not.toHaveBeenCalled()
})

test('an aborted presenter request never reserves a popup or changes the UI', async () => {
  const editor = await harness(true)
  await expect(editor.controller().control({ action: 'start' }, AbortSignal.abort())).rejects.toBeDefined()
  expect(editor.controller().stage).toBe('idle')
  expect(editor.prepare).not.toHaveBeenCalled()
})

test('a failed host stop retains the session so another stop can actually retry it', async () => {
  const editor = await harness()
  let state!: Awaited<ReturnType<PresenterController['control']>>
  await act(async () => { state = await editor.controller().control({ action: 'start' }) })
  await act(async () => editor.finish())
  editor.stop.mockRejectedValueOnce(new Error('Could not close audience'))
  await act(async () => { state = await editor.controller().control({ action: 'stop', operationId: state.operationId! }) })
  expect(state.stage).toBe('error')
  expect(state.message).toBe('Could not close audience')
  await act(async () => { state = await editor.controller().control({ action: 'stop', operationId: state.operationId! }) })
  expect(state.stage).toBe('idle')
  expect(editor.stop).toHaveBeenCalledTimes(2)
  expect(editor.stop).toHaveBeenLastCalledWith('session')
})


test.each(['cancel', 'unmount', 'changeWorkspace', 'changeMain', 'host-close'] as const)(
  '%s cancels owned compilation and notes instead of only discarding their results', async (action) => {
    const editor = await harness()
    let notesSignal: AbortSignal | undefined
    vi.mocked(editor.languageServiceSession.exportDocument).mockImplementationOnce(({ signal }) => {
      notesSignal = signal
      return new Promise((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason), { once: true }))
    })
    let pending!: Promise<void>
    await act(async () => { pending = editor.controller().start() })
    const request = editor.compileToSvgPages.mock.calls[0][0] as { requestId?: string }
    expect(request.requestId).toEqual(expect.any(String))
    expect(notesSignal).toBeDefined()
    await act(async () => {
      if (action === 'cancel') editor.controller().stop()
      else if (action === 'host-close') editor.receiveState(null)
      else if (action === 'unmount') editor.unmount()
      else editor[action]()
    })
    expect(editor.cancelRequest).toHaveBeenCalledExactlyOnceWith(request.requestId)
    expect(notesSignal?.aborted).toBe(true)
    await pending
    expect(editor.start).not.toHaveBeenCalled()
  }
)
