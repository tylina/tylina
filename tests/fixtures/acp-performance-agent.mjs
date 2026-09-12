#!/usr/bin/env node

import {
  PROTOCOL_VERSION,
  agent,
  ndJsonStream
} from '@agentclientprotocol/sdk'
import { Readable, Writable } from 'node:stream'

const sessionId = 'performance-session'
const stream = ndJsonStream(
  Writable.toWeb(process.stdout),
  Readable.toWeb(process.stdin)
)
let cancelled = false

agent({ name: 'tylina-performance-fixture' })
  .onRequest('initialize', () => ({
    protocolVersion: PROTOCOL_VERSION,
    agentCapabilities: {},
    agentInfo: {
      name: 'tylina-performance-fixture',
      title: 'Performance Fixture',
      version: '1.0.0'
    }
  }))
  .onRequest('session/new', () => ({
    sessionId,
    configOptions: []
  }))
  .onRequest('session/prompt', async (context) => {
    if (context.params.sessionId !== sessionId) {
      throw new Error('Unknown fixture session')
    }
    cancelled = false
    const notifyText = (text) => context.client.notify('session/update', {
      sessionId,
      update: {
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text }
      }
    })
    await notifyText('STREAM-START\n\n')
    let index = 0
    while (!cancelled && index < 20_000) {
      await notifyText(
        `Streaming paragraph ${index}: **Typst** editing remains responsive ` +
        'while the Agent transcript grows.\n\n'
      )
      index += 1
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 4))
    }
    await notifyText(`STREAM-END ${index}\n`)
    return { stopReason: 'end_turn' }
  })
  .onNotification('session/cancel', () => {
    cancelled = true
  })
  .connect(stream)
