#!/usr/bin/env node

import {
  PROTOCOL_VERSION,
  agent,
  ndJsonStream
} from '@agentclientprotocol/sdk'
import { Readable, Writable } from 'node:stream'

const sessionId = 'fixture-session'
let hasSession = false
const stream = ndJsonStream(
  Writable.toWeb(process.stdout),
  Readable.toWeb(process.stdin)
)

agent({ name: 'tylina-resume-fixture' })
  .onRequest('initialize', () => ({
    protocolVersion: PROTOCOL_VERSION,
    agentCapabilities: {
      sessionCapabilities: {
        resume: {},
        delete: {}
      }
    },
    agentInfo: {
      name: 'tylina-resume-fixture',
      title: 'Resume Fixture',
      version: '1.0.0'
    }
  }))
  .onRequest('session/new', () => {
    hasSession = true
    return {
      sessionId,
      configOptions: []
    }
  })
  .onRequest('session/resume', ({ params }) => {
    if (!hasSession || params.sessionId !== sessionId) {
      throw new Error('Unknown fixture session')
    }
    return {
      configOptions: []
    }
  })
  .onRequest('session/delete', ({ params }) => {
    if (!hasSession || params.sessionId !== sessionId) {
      throw new Error('Unknown fixture session')
    }
    hasSession = false
    return {}
  })
  .connect(stream)
