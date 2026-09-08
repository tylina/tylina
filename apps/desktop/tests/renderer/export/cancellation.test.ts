import { expect, test, vi } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'
import { createRequestCancellationScope } from '@tylina/editor-host/request-cancellation'
import { createSourceEditorLanguageServiceSession } from '../../../../../packages/editor/src/source-editor/language-service/session'
import type { SourceEditorLanguageServiceApi } from '@tylina/editor-host/source-editor-language-service'

test.each(['initialize', 'tinymist/fsChange', 'tinymist.pinMain', 'tinymist.exportQuery'])('export cancellation reaches an owned %s request before later work is queued', async (blocked) => {
  const scope = createRequestCancellationScope(), controller = new AbortController()
  let reached!: () => void
  const started = new Promise<void>((resolve) => { reached = resolve })
  let blockedId: string | undefined
  const api: SourceEditorLanguageServiceApi = {
    cancelRequest: vi.fn(scope.cancel), notify: vi.fn(async () => undefined), onNotification: () => () => {},
    request: vi.fn((request) => scope.run(request.requestId, (signal) => {
      const operation = request.method !== 'workspace/executeCommand' ? request.method : (request.params as { command?: string }).command
      if (operation !== blocked) return Promise.resolve({ capabilities: {} })
      blockedId = request.requestId
      reached()
      return new Promise((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason), { once: true }))
    }))
  }
  const workspace = createWorkspaceState({ rootPath: '/project', mainFilePath: '/project/main.typ', files: { '/project/main.typ': '= A page' },
    resources: { '/project/data.csv': { path: '/project/data.csv', kind: 'data', contentsBase64: 'eCx5' } } })
  const session = createSourceEditorLanguageServiceSession({ api })
  try {
    const result = session.exportDocument({ workspace, command: 'tinymist.exportQuery', options: {}, signal: controller.signal })
    const rejected = expect(result).rejects.toMatchObject({ name: 'AbortError' })
    await started
    expect(blockedId).toEqual(expect.any(String))
    const callsBeforeAbort = vi.mocked(api.request).mock.calls.length
    controller.abort()
    await rejected
    expect(api.cancelRequest).toHaveBeenCalledWith(blockedId)
    expect(api.request).toHaveBeenCalledTimes(callsBeforeAbort)
  } finally { session.dispose(); scope.dispose() }
})

test('a cancelled export does not stop shared initialization still needed by another caller', async () => {
  let initialize!: (value: unknown) => void
  const scope = createRequestCancellationScope()
  const api: SourceEditorLanguageServiceApi = {
    cancelRequest: vi.fn(scope.cancel), notify: vi.fn(async () => undefined), onNotification: () => () => {},
    request: vi.fn((request) => scope.run(request.requestId, () => request.method === 'initialize'
      ? new Promise((resolve) => { initialize = resolve }) : Promise.resolve({ data: 'notes' })))
  }
  const workspace = createWorkspaceState({ rootPath: '/project', mainFilePath: '/project/main.typ', files: { '/project/main.typ': '= A page' } })
  const session = createSourceEditorLanguageServiceSession({ api }), controller = new AbortController()
  try {
    const cancelled = expect(session.exportDocument({ workspace, command: 'tinymist.exportQuery', options: {}, signal: controller.signal }))
      .rejects.toMatchObject({ name: 'AbortError' })
    const other = session.exportDocument({ workspace, command: 'tinymist.exportQuery', options: {} })
    controller.abort()
    expect(api.cancelRequest).not.toHaveBeenCalled()
    initialize({ capabilities: {} })
    await cancelled
    await expect(other).resolves.toEqual({ data: 'notes' })
    expect(vi.mocked(api.request).mock.calls.filter(([request]) => request.method === 'initialize')).toHaveLength(1)
    expect(vi.mocked(api.request).mock.calls.filter(([request]) => (request.params as any).command === 'tinymist.exportQuery')).toHaveLength(1)
  } finally { session.dispose(); scope.dispose() }
})

test('an immediate retry owns fresh initialization while the cancelled attempt is still settling', async () => {
  const scope = createRequestCancellationScope(), controller = new AbortController()
  let initializations = 0, rejectOld!: () => void
  const api: SourceEditorLanguageServiceApi = {
    cancelRequest: scope.cancel, notify: async () => undefined, onNotification: () => () => {},
    request: (request) => scope.run(request.requestId, (signal) => {
      if (request.method !== 'initialize' || ++initializations > 1) return Promise.resolve({ capabilities: {} })
      return new Promise((_, reject) => { rejectOld = () => reject(signal!.reason) })
    })
  }
  const workspace = createWorkspaceState({ rootPath: '/project', mainFilePath: '/project/main.typ', files: { '/project/main.typ': '= A page' } })
  const session = createSourceEditorLanguageServiceSession({ api })
  try {
    const first = expect(session.exportDocument({ workspace, command: 'tinymist.exportQuery', options: {}, signal: controller.signal }))
      .rejects.toMatchObject({ name: 'AbortError' })
    controller.abort()
    const next = session.exportDocument({ workspace, command: 'tinymist.exportQuery', options: {} })
    const result = expect(next).resolves.toEqual({ capabilities: {} })
    rejectOld()
    await first
    await result
    expect(initializations).toBe(2)
  } finally { session.dispose(); scope.dispose() }
})
