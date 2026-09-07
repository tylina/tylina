import { afterEach, describe, expect, test, vi } from 'vitest'
import { createSupervisedWorkerTransport } from '../../../../../packages/document-intelligence/src/protocol/supervised-worker-transport'
import type { WorkerEndpoint } from '../../../../../packages/document-intelligence/src/protocol/worker-transport'
import type { SidecarRequest, SidecarServeRequest } from '../../../../../packages/document-intelligence/src/protocol/sidecar-request'

class Endpoint implements WorkerEndpoint {
  listeners = new Map<string, Set<(event: any) => void>>()
  sent: SidecarServeRequest[] = []
  terminated = 0
  postMessage(message: SidecarServeRequest) { this.sent.push(message) }
  addEventListener(type: string, listener: (event: any) => void) {
    const listeners = this.listeners.get(type) ?? new Set()
    listeners.add(listener); this.listeners.set(type, listeners)
  }
  removeEventListener(type: string, listener: (event: any) => void) { this.listeners.get(type)?.delete(listener) }
  terminate() { this.terminated++ }
  emit(type: string, event: unknown) { for (const listener of this.listeners.get(type) ?? []) listener(event) }
  respond(result: unknown) { this.emit('message', { data: { id: this.sent.at(-1)!.id, result } }) }
}

const request: SidecarRequest = {
  workspace: { rootPath: '/project', mainFilePath: '/project/main.typ', sourceRevision: 1,
    allowWorkspaceDisk: false, files: [], resources: [] },
  query: { kind: 'validateWorkspace' }
}

function setup() {
  const workers: Endpoint[] = []
  const failure = vi.fn()
  const transport = createSupervisedWorkerTransport(() => {
    const worker = new Endpoint(); workers.push(worker); return worker
  }, { timeoutMs: 100, startupTimeoutMs: 200, onFailure: failure })
  return { workers, transport, failure }
}

afterEach(() => vi.useRealTimers())

describe('supervised compiler lifetime', () => {
  test('request cancellation terminates the blocked Worker and all queued work without replay', async () => {
    const { workers, transport, failure } = setup()
    const controller = new AbortController()
    const cancelled = expect(transport.request(request, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    const queued = expect(transport.request(request)).rejects.toMatchObject({ name: 'AbortError' })
    controller.abort()
    await Promise.all([cancelled, queued])
    expect(workers[0].terminated).toBe(1)
    expect(failure).not.toHaveBeenCalled()
    const next = transport.request(request)
    workers[1].respond('fresh result')
    await expect(next).resolves.toBe('fresh result')
    expect(workers[1].sent).toHaveLength(1)
    transport.dispose()
  })

  test('an already cancelled request starts no Worker; aborting a completed request does not kill later work', async () => {
    const { workers, transport } = setup()
    await expect(transport.request(request, AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' })
    expect(workers).toHaveLength(0)
    const controller = new AbortController()
    const first = transport.request(request, controller.signal)
    workers[0].respond('first')
    await first
    const second = transport.request(request)
    controller.abort()
    expect(workers[0].terminated).toBe(0)
    workers[0].respond('second')
    await expect(second).resolves.toBe('second')
    transport.dispose()
  })

  test.each(['rootPath', 'mainFilePath'] as const)('changing %s terminates blocked work and rejects late requests', async (field) => {
    const { workers, transport, failure } = setup()
    transport.activateWorkspace!(request.workspace)
    const pending = expect(transport.request(request)).rejects.toThrow('disposed')
    const next = { ...request, workspace: { ...request.workspace, [field]: `${request.workspace[field]}-next` } }
    transport.activateWorkspace!(next.workspace)
    const result = transport.request(next)
    expect(workers[0].terminated).toBe(1)
    expect(workers).toHaveLength(2)
    await expect(transport.request(request)).rejects.toThrow('no longer active')
    workers[1].respond('next document')
    await expect(result).resolves.toBe('next document')
    await pending
    expect(failure).not.toHaveBeenCalled()
    transport.dispose()
  })

  test('a silent Worker times out every queued request and the next request starts fresh', async () => {
    vi.useFakeTimers()
    const { workers, transport, failure } = setup()
    const first = expect(transport.request(request)).rejects.toThrow('stopped responding')
    const queued = expect(transport.request(request)).rejects.toThrow('stopped responding')
    await vi.advanceTimersByTimeAsync(200)
    await Promise.all([first, queued])
    expect(failure).toHaveBeenCalledTimes(1)
    expect(workers[0].terminated).toBe(1)
    const recovered = transport.request(request)
    workers[1].respond('recovered')
    await expect(recovered).resolves.toBe('recovered')
    transport.dispose()
    expect(vi.getTimerCount()).toBe(0)
  })

  test('trapped preview compilation retries once as a full frame, then surfaces repeated failure', async () => {
    const { workers, transport } = setup()
    const preview: SidecarRequest = { ...request, query: { kind: 'compileToIncrementalSvgFrame', full: false } }
    const result = expect(transport.request(preview)).rejects.toThrow('second trap')
    workers[0].emit('error', { message: 'first trap' })
    await Promise.resolve()
    expect(workers[1].sent[0].query).toEqual({ kind: 'compileToIncrementalSvgFrame', full: true })
    workers[1].emit('error', { message: 'second trap' })
    await result
    expect(workers).toHaveLength(2)
    transport.dispose()
  })

  test('explicit cancellation terminates all waiting queries without retrying preview or reporting a crash', async () => {
    const workers: Endpoint[] = []
    const operations: Array<{ cancel(): void }> = []
    const finish = vi.fn()
    const failure = vi.fn()
    const transport = createSupervisedWorkerTransport(() => {
      const worker = new Endpoint(); workers.push(worker); return worker
    }, { observeOperation(operation) { operations.push(operation); return finish }, onFailure: failure })
    const preview: SidecarRequest = { ...request, query: { kind: 'compileToIncrementalSvgFrame', full: false } }
    const first = expect(transport.request(preview)).rejects.toMatchObject({ name: 'AbortError' })
    const queued = expect(transport.request(request)).rejects.toMatchObject({ name: 'AbortError' })
    operations[0].cancel()
    await Promise.all([first, queued])
    expect(workers[0].terminated).toBe(1)
    expect(workers).toHaveLength(1)
    expect(finish).toHaveBeenCalledTimes(2)
    expect(failure).not.toHaveBeenCalled()
    const next = transport.request(request)
    operations[0].cancel() // A stale notice cannot cancel a new engine.
    expect(workers[1].terminated).toBe(0)
    workers[1].respond('new operation')
    await expect(next).resolves.toBe('new operation')
    transport.dispose()
  })

  test('ordinary compiler errors keep the Worker and workspace revisions stay ordered', async () => {
    const { workers, transport, failure } = setup()
    const first = expect(transport.request(request)).rejects.toThrow('unknown variable')
    workers[0].emit('message', { data: { id: workers[0].sent[0].id, error: 'unknown variable' } })
    await first
    const next = transport.request({ ...request, workspace: { ...request.workspace, sourceRevision: 2 } })
    workers[0].respond('fixed')
    await expect(next).resolves.toBe('fixed')
    expect(workers[0].sent.map((value) => value.workspace.sourceRevision)).toEqual([1, 2])
    expect(failure).not.toHaveBeenCalled()
    transport.dispose()
  })
})
