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
