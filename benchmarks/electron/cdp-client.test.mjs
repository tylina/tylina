import assert from 'node:assert/strict'
import test from 'node:test'

import { connectCdp, delay } from './cdp-client.mjs'

test('CDP requests fail with the stalled method instead of hanging', async () => {
  const client = await connectCdp('ws://fixture', {
    requestTimeoutMs: 5,
    WebSocketImpl: FakeWebSocket
  })

  await assert.rejects(
    client.send('Runtime.evaluate'),
    /CDP Runtime\.evaluate timed out after 5 ms/u
  )
  client.close()
})

test('CDP responses cancel their request timeout', async () => {
  const client = await connectCdp('ws://fixture', {
    requestTimeoutMs: 5,
    WebSocketImpl: FakeWebSocket
  })
  const response = client.send('Page.enable')
  const request = JSON.parse(FakeWebSocket.instance.sent.at(-1))
  FakeWebSocket.instance.emit('message', {
    data: JSON.stringify({ id: request.id, result: { enabled: true } }),
  })

  assert.deepEqual(await response, { enabled: true })
  await delay(10)
  client.close()
})

class FakeWebSocket {
  static instance

  listeners = new Map()
  sent = []

  constructor() {
    FakeWebSocket.instance = this
    queueMicrotask(() => this.emit('open', {}))
  }

  addEventListener(type, listener, options = {}) {
    const listeners = this.listeners.get(type) ?? []
    listeners.push({ listener, once: options.once === true })
    this.listeners.set(type, listeners)
  }

  send(message) {
    this.sent.push(message)
  }

  close() {
    this.emit('close', {})
  }

  emit(type, event) {
    const listeners = [...(this.listeners.get(type) ?? [])]
    for (const entry of listeners) {
      entry.listener(event)
      if (entry.once) {
        this.listeners.set(
          type,
          (this.listeners.get(type) ?? []).filter(
            (candidate) => candidate !== entry,
          ),
        )
      }
    }
  }
}
