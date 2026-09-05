import { describe, expect, it } from 'vitest'
import { createRpcPeer } from '../../../../../packages/editor-host/src/message-port-rpc'

describe('embedding MessagePort ownership', () => {
  it('correlates concurrent requests in both directions and reports host failures', async () => {
    const channel = new MessageChannel()
    const left = createRpcPeer(channel.port1, { request: () => 'left' })
    const right = createRpcPeer(channel.port2, { request(method, value) {
      if (method === 'reject') throw new Error('Host rejected this request')
      return value
    } })
    try {
      expect(await Promise.all([left.request('echo', 'one'), right.request('read'), left.request('echo', 'two')]))
        .toEqual(['one', 'left', 'two'])
      await expect(left.request('reject')).rejects.toThrow('Host rejected')
    } finally { left.close(); right.close() }
  })

  it('keeps a pending save ordered until acknowledgment and rejects it on disposal', async () => {
    const channel = new MessageChannel()
    let entered!: () => void
    const started = new Promise<void>((resolve) => { entered = resolve })
    const left = createRpcPeer(channel.port1, { request: () => undefined }, 1)
    const right = createRpcPeer(channel.port2, { request() {
      entered(); return new Promise(() => undefined)
    } })
    const pending = left.request('save', undefined, { timeoutMs: 0 })
    const rejected = expect(pending).rejects.toThrow('disposed')
    await started
    left.close()
    await rejected
    right.close()
  })
})
