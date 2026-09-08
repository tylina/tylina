import { afterEach, expect, test, vi } from 'vitest'
import { createBrowserLanguageService } from '../../../../../../packages/wasm-runtime/src/language-service'

class WorkerStub {
  static instances: WorkerStub[] = []
  onmessage?: (event: { data: unknown }) => void
  sent: Array<{ id: number; method: string }> = []
  terminate = vi.fn()
  constructor() { WorkerStub.instances.push(this) }
  postMessage(message: { id: number; method: string }) { this.sent.push(message) }
  respond(result: unknown) { this.onmessage?.({ data: { id: this.sent.at(-1)!.id, result } }) }
}
afterEach(() => { vi.unstubAllGlobals(); WorkerStub.instances = [] })

test('request IDs cancel worker ownership, and a completed ID cannot stop its replacement', async () => {
  vi.stubGlobal('Worker', WorkerStub)
  const api = createBrowserLanguageService()
  const rejected = expect(api.request({ requestId: 'notes', method: 'workspace/executeCommand', params: {} }))
    .rejects.toMatchObject({ name: 'AbortError' })
  await api.cancelRequest('foreign')
  expect(WorkerStub.instances[0].terminate).not.toHaveBeenCalled()
  await api.cancelRequest('notes')
  await rejected
  expect(WorkerStub.instances[0].terminate).toHaveBeenCalledOnce()
  const next = api.request({ requestId: 'next', method: 'initialize', params: {} })
  await api.cancelRequest('notes')
  expect(WorkerStub.instances[1].terminate).not.toHaveBeenCalled()
  WorkerStub.instances[1].respond({ capabilities: {} })
  await next
  await api.cancelRequest('next')
  expect(WorkerStub.instances[1].terminate).not.toHaveBeenCalled()
  api.dispose()
})

test('cancelling one initialization consumer preserves another consumer of the same worker', async () => {
  vi.stubGlobal('Worker', WorkerStub)
  const api = createBrowserLanguageService()
  const first = expect(api.request({ requestId: 'first', method: 'initialize', params: {} }))
    .rejects.toMatchObject({ name: 'AbortError' })
  const second = api.request({ requestId: 'second', method: 'initialize', params: {} })
  await api.cancelRequest('first')
  expect(WorkerStub.instances[0].terminate).not.toHaveBeenCalled()
  WorkerStub.instances[0].respond({ capabilities: {} })
  await first
  await expect(second).resolves.toEqual({ capabilities: {} })
  api.dispose()
})

test('cancellation releases all LSP waiters and stale initialize rejection cannot kill its replacement', async () => {
  vi.stubGlobal('Worker', WorkerStub)
  const operations: Array<{ cancel(): void }> = []
  const finish = vi.fn(), reset = vi.fn()
  const api = createBrowserLanguageService({ observeOperation(operation) { operations.push(operation); return finish } })
  api.onReset!(reset)
  const initialize = { method: 'initialize', params: { rootUri: 'file:///workspace' } }
  const first = expect(api.request(initialize)).rejects.toMatchObject({ name: 'AbortError' })
  const queued = expect(api.request({ method: 'textDocument/hover', params: {} })).rejects.toMatchObject({ name: 'AbortError' })
  operations[0].cancel()
  const next = api.request(initialize)
  await Promise.all([first, queued])
  expect(reset).toHaveBeenCalledOnce()
  expect(finish).toHaveBeenCalledTimes(2)
  expect(WorkerStub.instances[0].terminate).toHaveBeenCalledOnce()
  expect(WorkerStub.instances[1].terminate).not.toHaveBeenCalled()
  operations[0].cancel()
  WorkerStub.instances[0].respond('stale')
  WorkerStub.instances[1].respond('new server')
  await expect(next).resolves.toBe('new server')
  api.dispose()
})

test('LSP progress does not become a notification or settle the request, and cancellation removes it', async () => {
  vi.stubGlobal('Worker', WorkerStub)
  const update = vi.fn(), finish = Object.assign(vi.fn(), { update }), notify = vi.fn()
  let cancel = () => {}
  const api = createBrowserLanguageService({ observeOperation(operation) { cancel = operation.cancel; return finish } })
  api.onNotification(notify)
  const result = expect(api.request({ method: 'textDocument/hover', params: {} })).rejects.toMatchObject({ name: 'AbortError' })
  const worker = WorkerStub.instances[0]
  worker.onmessage!({ data: { id: 1, type: 'progress', progress: { phase: 'packages', completed: 0, total: 2 } } })
  expect(update).toHaveBeenCalledWith({ phase: 'packages', completed: 0, total: 2 })
  expect(finish).not.toHaveBeenCalled()
  expect(notify).not.toHaveBeenCalled()
  cancel()
  await result
  worker.onmessage!({ data: { id: 1, type: 'progress', progress: { phase: 'running' } } })
  expect(update).toHaveBeenCalledOnce()
  expect(finish).toHaveBeenCalledOnce()
  api.dispose()
})
