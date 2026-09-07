import { describe, expect, it, vi } from 'vitest'
import { createRpcPeer } from '../../../../../packages/editor-host/src/message-port-rpc'
import { EngineOperationCancelled } from '@tylina/document-intelligence/protocol'

function deferred<T = void>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

describe('embedding request cancellation', () => {
  it('cancels only the addressed request and waits for its actual cleanup', async () => {
    const channel = new MessageChannel()
    const entered = deferred<AbortSignal>()
    const aborted = deferred()
    const cleanup = deferred()
    const left = createRpcPeer(channel.port1, { request: () => 'reverse' })
    const right = createRpcPeer(channel.port2, { async request(method, _params, signal) {
      if (method !== 'slow') return 'unaffected'
      entered.resolve(signal)
      signal.addEventListener('abort', () => aborted.resolve(), { once: true })
      await cleanup.promise
      return 'late success'
    } })
    const controller = new AbortController()
    let settled = false
    const operation = left.request('slow', undefined, { signal: controller.signal, timeoutMs: 0 })
    const result = operation.catch((error: unknown) => error).finally(() => { settled = true })
    try {
      await entered.promise
      controller.abort(new Error('User cancelled'))
      await aborted.promise
      expect(settled).toBe(false)
      expect(await left.request('fast')).toBe('unaffected')
      expect(await right.request('reverse')).toBe('reverse')
      cleanup.resolve()
      expect(await result).toBe(controller.signal.reason)
    } finally { cleanup.resolve(); left.close(); right.close() }
  })

  it('does not dispatch pre-cancelled calls or retain completed cancellation listeners', async () => {
    const channel = new MessageChannel()
    const handler = vi.fn(() => 'done')
    const left = createRpcPeer(channel.port1, { request: handler })
    const right = createRpcPeer(channel.port2, { request: handler })
    const controller = new AbortController()
    const remove = vi.spyOn(controller.signal, 'removeEventListener')
    try {
      expect(await left.request('done', undefined, { signal: controller.signal })).toBe('done')
      expect(remove).toHaveBeenCalledWith('abort', expect.any(Function))
      controller.abort()
      await expect(left.request('never', undefined, { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
      expect(handler).toHaveBeenCalledTimes(1)
      expect(await left.request('next')).toBe('done')
    } finally { left.close(); right.close() }
  })

  it('notifies the owner on timeout without closing other requests', async () => {
    const channel = new MessageChannel()
    const aborted = deferred()
    const left = createRpcPeer(channel.port1, { request: () => undefined })
    const right = createRpcPeer(channel.port2, { async request(method, _params, signal) {
      if (method === 'fast') return 'ok'
      await new Promise<void>((resolve) => signal.addEventListener('abort', () => { aborted.resolve(); resolve() }, { once: true }))
    } })
    try {
      await expect(left.request('slow', undefined, { timeoutMs: 20 })).rejects.toThrow('timed out')
      await aborted.promise
      expect(await left.request('fast')).toBe('ok')
    } finally { left.close(); right.close() }
  })

  it('aborts incoming host work when the peer closes', async () => {
    const channel = new MessageChannel()
    const entered = deferred()
    const aborted = deferred()
    const left = createRpcPeer(channel.port1, { request: () => undefined })
    const right = createRpcPeer(channel.port2, { async request(_method, _params, signal) {
      entered.resolve()
      await new Promise<void>((resolve) => signal.addEventListener('abort', () => { aborted.resolve(); resolve() }, { once: true }))
    } })
    const result = left.request('read').catch((error: unknown) => error)
    try {
      await entered.promise
      left.close()
      await aborted.promise
      expect(await result).toMatchObject({ message: expect.stringContaining('disposed') })
    } finally { left.close(); right.close() }
  })

  it('preserves engine cancellation classification even without a caller signal', async () => {
    const channel = new MessageChannel()
    const left = createRpcPeer(channel.port1, { request: () => undefined })
    const right = createRpcPeer(channel.port2, { request() { throw new EngineOperationCancelled() } })
    try { await expect(left.request('sibling')).rejects.toBeInstanceOf(EngineOperationCancelled) }
    finally { left.close(); right.close() }
  })
})
