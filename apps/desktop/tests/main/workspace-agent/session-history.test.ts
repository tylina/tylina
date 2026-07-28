import { describe, expect, test } from 'vitest'

import {
  appendWorkspaceAgentReplayEvent,
  createWorkspaceAgentReplayBuffer,
  projectWorkspaceAgentStoredSessions
} from '../../../src/main/workspace-agent/session-history'

describe('workspace agent session history', () => {
  test('preserves agent order while filtering foreign and duplicate sessions', () => {
    const projected = projectWorkspaceAgentStoredSessions({
      expectedCwd: '/workspace',
      openSessionIds: new Map([['open-session', 'local-session']]),
      sessions: [{
        sessionId: 'open-session',
        cwd: '/workspace',
        title: ' Open conversation ',
        updatedAt: '2026-07-29T08:00:00.000Z'
      }, {
        sessionId: 'stored-session',
        cwd: '/workspace',
        title: '',
        updatedAt: 'not-a-date'
      }, {
        sessionId: 'stored-session',
        cwd: '/workspace',
        title: 'Duplicate'
      }, {
        sessionId: 'foreign-session',
        cwd: '/other-workspace',
        title: 'Foreign'
      }]
    })

    expect(projected).toEqual([{
      agentSessionId: 'open-session',
      cwd: '/workspace',
      title: 'Open conversation',
      updatedAt: '2026-07-29T08:00:00.000Z',
      localSessionId: 'local-session'
    }, {
      agentSessionId: 'stored-session',
      cwd: '/workspace',
      title: null,
      updatedAt: null,
      localSessionId: null
    }])
  })

  test('keeps the newest bounded replay events and marks truncation', () => {
    const buffer = createWorkspaceAgentReplayBuffer()
    for (let index = 0; index < 4097; index += 1) {
      appendWorkspaceAgentReplayEvent(buffer, {
        type: 'message-chunk',
        role: 'agent',
        messageId: `message-${index}`,
        text: `${index}`,
        sessionId: 'local-session',
        sequence: index + 1
      })
    }

    expect(buffer.events).toHaveLength(4096)
    expect(buffer.events[0]).toMatchObject({
      sequence: 2,
      text: '1'
    })
    expect(buffer.events.at(-1)).toMatchObject({
      sequence: 4097,
      text: '4096'
    })
    expect(buffer.truncated).toBe(true)
  })
})
