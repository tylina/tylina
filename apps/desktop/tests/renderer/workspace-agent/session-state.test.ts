import { describe, expect, test } from 'vitest'

import {
  addWorkspaceAgentSession,
  createWorkspaceAgentConversationState,
  EMPTY_WORKSPACE_AGENT_SESSION_COLLECTION,
  getWorkspaceAgentSessions,
  reduceWorkspaceAgentSessionEvents,
  removeWorkspaceAgentSession,
  selectWorkspaceAgentSession,
  updateWorkspaceAgentSession
} from '../../../../../packages/editor/src/workspace-agent/session-state'

describe('workspace agent session state', () => {
  test('keeps independent drafts while selecting live sessions', () => {
    const first = createWorkspaceAgentConversationState(
      createDescriptor('agent-1', '/workspace/one'),
      null
    )
    const second = createWorkspaceAgentConversationState(
      createDescriptor('agent-2', '/workspace/two'),
      null
    )
    let collection = addWorkspaceAgentSession(
      addWorkspaceAgentSession(
        EMPTY_WORKSPACE_AGENT_SESSION_COLLECTION,
        first
      ),
      second
    )
    collection = updateWorkspaceAgentSession(
      collection,
      'agent-1',
      (session) => ({ ...session, prompt: 'First draft' })
    )
    collection = updateWorkspaceAgentSession(
      collection,
      'agent-2',
      (session) => ({ ...session, prompt: 'Second draft' })
    )
    collection = selectWorkspaceAgentSession(collection, 'agent-1')

    expect(collection.activeSessionId).toBe('agent-1')
    expect(collection.sessions.map((session) => session.prompt)).toEqual([
      'First draft',
      'Second draft'
    ])
  })

  test('projects and restores the active conversation per workspace', () => {
    const first = createWorkspaceAgentConversationState(
      createDescriptor('agent-1', '/workspace/one'),
      null
    )
    const second = createWorkspaceAgentConversationState(
      createDescriptor('agent-2', '/workspace/two'),
      null
    )
    let collection = addWorkspaceAgentSession(
      addWorkspaceAgentSession(
        EMPTY_WORKSPACE_AGENT_SESSION_COLLECTION,
        first
      ),
      second
    )

    collection = selectWorkspaceAgentSession(collection, 'agent-1')
    expect(getWorkspaceAgentSessions(collection, '/workspace/one')).toEqual({
      sessions: [first],
      activeSession: first,
      activeSessionId: 'agent-1'
    })
    expect(getWorkspaceAgentSessions(collection, '/workspace/two')).toEqual({
      sessions: [second],
      activeSession: second,
      activeSessionId: 'agent-2'
    })

    collection = selectWorkspaceAgentSession(collection, 'agent-2')
    expect(
      getWorkspaceAgentSessions(collection, '/workspace/one').activeSessionId
    ).toBe('agent-1')
  })

  test('routes background events by session id and sequence', () => {
    const collection = addWorkspaceAgentSession(
      addWorkspaceAgentSession(
        EMPTY_WORKSPACE_AGENT_SESSION_COLLECTION,
        createWorkspaceAgentConversationState(
          createDescriptor('agent-1', '/workspace'),
          null
        )
      ),
      createWorkspaceAgentConversationState(
        createDescriptor('agent-2', '/workspace'),
        null
      )
    )
    const next = reduceWorkspaceAgentSessionEvents(collection, [{
      type: 'message-chunk',
      role: 'agent',
      messageId: 'reply-1',
      text: 'Background result',
      sessionId: 'agent-1',
      sequence: 1
    }, {
      type: 'session-state',
      status: 'running',
      error: null,
      stopReason: null,
      disconnected: false,
      reconnectable: false,
      sessionId: 'missing',
      sequence: 1
    }])

    expect(next.activeSessionId).toBe('agent-2')
    expect(next.sessions[0]?.view.transcript[0]).toMatchObject({
      type: 'message',
      text: 'Background result'
    })
    expect(next.sessions[1]?.view.transcript).toEqual([])
  })

  test('coalesces consecutive streaming chunks before updating a session', () => {
    const collection = addWorkspaceAgentSession(
      EMPTY_WORKSPACE_AGENT_SESSION_COLLECTION,
      createWorkspaceAgentConversationState(
        createDescriptor('agent-1', '/workspace'),
        null
      )
    )
    const events = Array.from({ length: 500 }, (_value, index) => ({
      type: 'message-chunk' as const,
      role: 'agent' as const,
      messageId: 'reply-1',
      text: `${index},`,
      sessionId: 'agent-1',
      sequence: index + 1
    }))

    const next = reduceWorkspaceAgentSessionEvents(collection, events)

    expect(next.sessions[0]?.view.lastSequence).toBe(500)
    expect(next.sessions[0]?.view.transcript).toHaveLength(1)
    expect(next.sessions[0]?.view.transcript[0]).toMatchObject({
      type: 'message',
      text: events.map((event) => event.text).join('')
    })
  })

  test('selects the adjacent live session when the active one closes', () => {
    const sessions = ['agent-1', 'agent-2', 'agent-3'].reduce(
      (collection, id) =>
        addWorkspaceAgentSession(
          collection,
          createWorkspaceAgentConversationState(
            createDescriptor(id, '/workspace'),
            null
          )
        ),
      EMPTY_WORKSPACE_AGENT_SESSION_COLLECTION
    )
    const middleSelected = selectWorkspaceAgentSession(sessions, 'agent-2')
    const withoutMiddle = removeWorkspaceAgentSession(
      middleSelected,
      'agent-2'
    )
    const withoutLast = removeWorkspaceAgentSession(
      withoutMiddle,
      'agent-3'
    )

    expect(withoutMiddle.activeSessionId).toBe('agent-3')
    expect(withoutLast.activeSessionId).toBe('agent-1')
  })

  test('selects an adjacent session only inside the closed workspace', () => {
    let collection = [
      ['agent-1', '/workspace/one'],
      ['agent-2', '/workspace/two'],
      ['agent-3', '/workspace/one']
    ].reduce(
      (current, [id, rootPath]) =>
        addWorkspaceAgentSession(
          current,
          createWorkspaceAgentConversationState(
            createDescriptor(id!, rootPath!),
            null
          )
        ),
      EMPTY_WORKSPACE_AGENT_SESSION_COLLECTION
    )
    collection = selectWorkspaceAgentSession(collection, 'agent-1')
    collection = removeWorkspaceAgentSession(collection, 'agent-1')

    expect(
      getWorkspaceAgentSessions(collection, '/workspace/one').activeSessionId
    ).toBe('agent-3')
    expect(
      getWorkspaceAgentSessions(collection, '/workspace/two').activeSessionId
    ).toBe('agent-2')
  })

  test('clears only the matching session config request after an update', () => {
    let collection = addWorkspaceAgentSession(
      addWorkspaceAgentSession(
        EMPTY_WORKSPACE_AGENT_SESSION_COLLECTION,
        createWorkspaceAgentConversationState(
          createDescriptor('agent-1', '/workspace'),
          null
        )
      ),
      createWorkspaceAgentConversationState(
        createDescriptor('agent-2', '/workspace'),
        null
      )
    )
    collection = updateWorkspaceAgentSession(
      collection,
      'agent-1',
      (session) => ({ ...session, pendingConfigOptionId: 'model' })
    )
    collection = updateWorkspaceAgentSession(
      collection,
      'agent-2',
      (session) => ({ ...session, pendingConfigOptionId: 'mode' })
    )

    const next = reduceWorkspaceAgentSessionEvents(collection, [{
      type: 'config-options',
      options: [],
      sessionId: 'agent-1',
      sequence: 1
    }])

    expect(next.sessions[0]?.pendingConfigOptionId).toBeNull()
    expect(next.sessions[1]?.pendingConfigOptionId).toBe('mode')
  })
})

function createDescriptor(
  id: string,
  workspaceRootPath: string
) {
  return {
    id,
    agentSessionId: `acp-${id}`,
    agentId: 'bundled-codex',
    title: 'Codex',
    workspaceRootPath,
    cwd: workspaceRootPath,
    agentName: 'Codex',
    protocolVersion: 1,
    status: 'ready' as const,
    disconnected: false,
    reconnectable: false,
    authMethods: [],
    capabilities: {
      listSessions: true,
      loadSession: true,
      resumeSession: true,
      deleteSession: true
    },
    configOptions: [],
    commands: [],
    usage: null,
    restoration: null
  }
}
