#!/usr/bin/env node

import {
  PROTOCOL_VERSION,
  agent,
  ndJsonStream
} from '@agentclientprotocol/sdk'
import { appendFile } from 'node:fs/promises'
import { Readable, Writable } from 'node:stream'

const capturePath = process.env.TYLINA_ACP_MCP_CAPTURE_PATH
const sessionId = 'mcp-fixture-session'
const stream = ndJsonStream(
  Writable.toWeb(process.stdout),
  Readable.toWeb(process.stdin)
)

async function capture(method, params) {
  if (!capturePath) return
  await appendFile(
    capturePath,
    `${JSON.stringify({ method, params })}\n`,
    'utf8'
  )
}

agent({ name: 'tylina-mcp-fixture' })
  .onRequest('initialize', () => ({
    protocolVersion: PROTOCOL_VERSION,
    agentCapabilities: {
      loadSession: true,
      promptCapabilities: {
        image: true,
        audio: false,
        embeddedContext: false
      },
      sessionCapabilities: {
        resume: {}
      }
    },
    agentInfo: {
      name: 'tylina-mcp-fixture',
      title: 'MCP Fixture',
      version: '1.0.0'
    }
  }))
  .onRequest('session/new', async ({ params }) => {
    await capture('session/new', params)
    return { sessionId, configOptions: [] }
  })
  .onRequest('session/load', async ({ params }) => {
    await capture('session/load', params)
    return { configOptions: [] }
  })
  .onRequest('session/resume', async ({ params }) => {
    await capture('session/resume', params)
    return { configOptions: [] }
  })
  .connect(stream)
