import { describe, expect, test } from 'vitest'
import { createWorkerTransport, type WorkerEndpoint } from './worker-transport'
import type { SidecarServeRequest } from './sidecar-request'

class Endpoint implements WorkerEndpoint {
  listeners = new Map<string, Set<(event: any) => void>>()
  sent: SidecarServeRequest[] = []
  terminated = 0
  postMessage(message: SidecarServeRequest) { this.sent.push(message) }
  addEventListener(type: string, listener: (event: any) => void) {
    const listeners = this.listeners.get(type) ?? new Set()
    listeners.add(listener)
    this.listeners.set(type, listeners)
  }
  removeEventListener(type: string, listener: (event: any) => void) { this.listeners.get(type)?.delete(listener) }
  terminate() { this.terminated++ }
  emit(type: string, event: unknown) { for (const listener of this.listeners.get(type) ?? []) listener(event) }
  respond(data: unknown) { this.emit('message', { data }) }
}

const request = {
  workspace: { rootPath: '/project', mainFilePath: '/project/main.typ', sourceRevision: 1,
    allowWorkspaceDisk: false, files: [], resources: [] },
  query: { kind: 'validateWorkspace' as const }
}

describe('Worker query transport', () => {
  test('correlates out-of-order responses without reordering outgoing revisions', async () => {
    const worker = new Endpoint()
    const transport = createWorkerTransport(worker)
    const first = transport.request(request)
    const second = transport.request({ ...request, workspace: { ...request.workspace, sourceRevision: 2 } })
    expect(worker.sent.map(({ workspace }) => workspace.sourceRevision)).toEqual([1, 2])
    worker.respond({ id: worker.sent[1].id, result: 'second' })
    worker.respond({ id: worker.sent[0].id, result: 'first' })
    await expect(first).resolves.toBe('first')
    await expect(second).resolves.toBe('second')
    transport.dispose()
  })

  test('a compile error rejects only its request; a crashed Worker rejects all pending calls', async () => {
    const worker = new Endpoint()
    const transport = createWorkerTransport(worker)
    const invalid = transport.request(request)
    const next = transport.request(request)
    const invalidCheck = expect(invalid).rejects.toThrow('unknown variable')
    const nextCheck = expect(next).rejects.toThrow('compiler trapped')
    worker.respond({ id: worker.sent[0].id, error: 'unknown variable' })
    await invalidCheck
    worker.emit('error', { message: 'compiler trapped' })
    await nextCheck
    await expect(transport.request(request)).rejects.toThrow('compiler trapped')
    expect(worker.terminated).toBe(1)
  })

  test('dispose settles pending requests, removes listeners, and terminates exactly once', async () => {
    const worker = new Endpoint()
    const transport = createWorkerTransport(worker)
    const pending = expect(transport.request(request)).rejects.toThrow('disposed')
    transport.dispose()
    transport.dispose()
    await pending
    expect([...worker.listeners.values()].every((listeners) => listeners.size === 0)).toBe(true)
    expect(worker.terminated).toBe(1)
  })

  test('malformed protocol responses fail pending requests explicitly', async () => {
    const worker = new Endpoint()
    const transport = createWorkerTransport(worker)
    const pending = expect(transport.request(request)).rejects.toThrow('invalid response')
    worker.respond({ id: worker.sent[0].id })
    await pending
    expect(worker.terminated).toBe(1)
  })
})

test('progress is correlated without completing requests or extending their deadlines', async () => {
  const { vi } = await import('vitest')
  vi.useFakeTimers()
  const worker = new Endpoint(), update = vi.fn(), finish = Object.assign(vi.fn(), { update })
  const transport = createWorkerTransport(worker, { startupTimeoutMs: 1000, observeOperation: () => finish })
  const result = expect(transport.request(request)).rejects.toThrow('stopped responding')
  worker.respond({ id: 99, type: 'progress', progress: { phase: 'running' } })
  worker.respond({ id: 1, type: 'progress', progress: { phase: 'fonts', completed: 4, total: 3 } })
  expect(update).not.toHaveBeenCalled()
  worker.respond({ id: 1, type: 'progress', progress: { phase: 'fonts', completed: 1, total: 3 } })
  expect(update).toHaveBeenCalledWith({ phase: 'fonts', completed: 1, total: 3 })
  expect(finish).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1000)
  await result
  expect(finish).toHaveBeenCalledOnce()
  transport.dispose()
  vi.useRealTimers()
})
