import { describe, expect, test } from 'vitest'

import {
  createWorkspaceAgentViewState,
  reduceWorkspaceAgentView
} from '../../src/workspace-agent/model'
import type {
  WorkspaceAgentEvent,
  WorkspaceAgentSessionDescriptor
} from '@tylina/editor-host/workspace-agent'

const descriptor: WorkspaceAgentSessionDescriptor = {
  id: 'local-session',
  agentSessionId: 'acp-session',
  agentId: 'bundled-codex',
  title: 'Codex',
  workspaceRootPath: '/workspace',
  cwd: '/workspace',
  agentName: 'Codex',
  protocolVersion: 1,
  status: 'ready',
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

type WorkspaceAgentEventPayload =
  WorkspaceAgentEvent extends infer Event
    ? Event extends WorkspaceAgentEvent
      ? Omit<Event, 'sessionId' | 'sequence'>
      : never
    : never

describe('workspace agent view model', () => {
  test('coalesces streamed message chunks without reordering tool calls', () => {
    let state = createWorkspaceAgentViewState(descriptor)
    state = apply(state, {
      type: 'message-chunk',
      role: 'agent',
      messageId: 'answer-1',
      text: 'Hello'
    }, 1)
    state = apply(state, {
      type: 'message-chunk',
      role: 'agent',
      messageId: 'answer-1',
      text: ' world'
    }, 2)
    state = apply(state, {
      type: 'tool-call',
      toolCallId: 'tool-1',
      title: 'Read main.typ',
      kind: 'read',
      status: 'pending',
      locations: [{ path: '/workspace/main.typ', line: 4 }],
      details: { input: '{"path":"main.typ"}' }
    }, 3)
    state = apply(state, {
      type: 'tool-call',
      toolCallId: 'tool-1',
      title: null,
      kind: null,
      status: 'completed',
      locations: null,
      details: { output: '{"status":"ok"}' }
    }, 4)

    expect(state.transcript).toEqual([
      expect.objectContaining({ type: 'message', text: 'Hello world' }),
      expect.objectContaining({
        type: 'tool',
        title: 'Read main.typ',
        status: 'completed',
        locations: [{ path: '/workspace/main.typ', line: 4 }],
        details: {
          input: '{"path":"main.typ"}',
          output: '{"status":"ok"}'
        }
      })
    ])
  })

  test('keeps audit receipts out of the user-visible tool transcript', () => {
    let state = createWorkspaceAgentViewState(descriptor)
    state = apply(state, {
      type: 'tool-call',
      toolCallId: 'render-page',
      title: 'Render page',
      kind: 'read',
      status: 'in_progress',
      locations: [],
      details: { input: 'Page 1 at 144 PPI' },
      receipt: {
        command: 'render.page',
        args: { page: 1, ppi: 144 }
      }
    }, 1)
    state = apply(state, {
      type: 'tool-call',
      toolCallId: 'render-page',
      title: null,
      kind: null,
      status: 'completed',
      locations: null,
      details: { output: 'Rendered main.typ page 1 at 144 PPI.' },
      receipt: {
        structuredContent: {
          mainFile: 'main.typ',
          page: 1,
          imageSizePixels: { width: 1191, height: 839 }
        }
      }
    }, 2)

    expect(state.transcript).toEqual([{
      id: 'tool:render-page',
      type: 'tool',
      toolCallId: 'render-page',
      title: 'Render page',
      kind: 'read',
      status: 'completed',
      locations: [],
      details: {
        input: 'Page 1 at 144 PPI',
        output: 'Rendered main.typ page 1 at 144 PPI.'
      }
    }])
  })

  test('ignores stale or foreign events and records resolved permissions', () => {
    let state = createWorkspaceAgentViewState(descriptor)
    state = apply(state, {
      type: 'permission',
      requestId: 'permission-1',
      toolCallId: 'tool-1',
      title: 'Edit main.typ',
      kind: 'edit',
      options: [{ id: 'allow', name: 'Allow once', kind: 'allow_once' }]
    }, 2)
    const afterPermission = state
    state = apply(state, {
      type: 'session-state',
      status: 'error',
      error: 'stale',
      stopReason: null,
      disconnected: false,
      reconnectable: false
    }, 1)
    expect(state).toBe(afterPermission)

    state = reduceWorkspaceAgentView(state, {
      type: 'permission-resolved',
      requestId: 'permission-1',
      optionId: 'allow'
    })
    expect(state.transcript[0]).toMatchObject({
      type: 'permission',
      selectedOptionId: 'allow'
    })
  })

  test('tracks a disconnected session independently from ordinary request errors', () => {
    let state = createWorkspaceAgentViewState(descriptor)
    state = apply(state, {
      type: 'session-state',
      status: 'error',
      error: 'Agent process exited',
      stopReason: null,
      disconnected: true,
      reconnectable: true
    }, 1)

    expect(state).toMatchObject({
      status: 'error',
      error: 'Agent process exited',
      disconnected: true,
      reconnectable: true
    })

    state = apply(state, {
      type: 'session-state',
      status: 'connecting',
      error: null,
      stopReason: null,
      disconnected: false,
      reconnectable: false
    }, 2)
    expect(state).toMatchObject({
      status: 'connecting',
      error: null,
      disconnected: false,
      reconnectable: false
    })
  })

  test('replaces session configuration with the agent authoritative state', () => {
    let state = createWorkspaceAgentViewState(descriptor)
    state = apply(state, {
      type: 'config-options',
      options: [{
        id: 'model',
        name: 'Model',
        description: null,
        category: 'model',
        type: 'select',
        currentValue: 'deep',
        options: [{
          type: 'option',
          value: 'deep',
          name: 'Deep',
          description: null
        }]
      }]
    }, 1)

    expect(state.configOptions).toEqual([
      expect.objectContaining({ id: 'model', currentValue: 'deep' })
    ])
  })

  test('replaces the advertised command snapshot without transcript changes', () => {
    let state = createWorkspaceAgentViewState({
      ...descriptor,
      commands: [{
        name: 'status',
        description: 'Show status.',
        inputHint: null
      }]
    })
    state = apply(state, {
      type: 'commands',
      commands: [{
        name: '$touying',
        description: 'Create slides.',
        inputHint: 'topic'
      }]
    }, 1)

    expect(state.commands).toEqual([{
      name: '$touying',
      description: 'Create slides.',
      inputHint: 'topic'
    }])
    expect(state.transcript).toEqual([])
  })

  test('restores and updates usage without adding transcript items', () => {
    let state = createWorkspaceAgentViewState({
      ...descriptor,
      usage: {
        used: 12_000,
        size: 200_000,
        cost: null
      }
    })
    state = apply(state, {
      type: 'usage',
      usage: {
        used: 53_000,
        size: 200_000,
        cost: { amount: 0.045, currency: 'USD' }
      }
    }, 1)

    expect(state.usage).toEqual({
      used: 53_000,
      size: 200_000,
      cost: { amount: 0.045, currency: 'USD' }
    })
    expect(state.transcript).toEqual([])
  })

  test('replays restored user messages and restoration provenance', () => {
    let state = createWorkspaceAgentViewState(descriptor)
    state = apply(state, {
      type: 'message-chunk',
      role: 'user',
      messageId: 'user-1',
      text: 'Continue the report.'
    }, 1)
    state = apply(state, {
      type: 'session-restoration',
      restoration: { mode: 'loaded', truncated: true }
    }, 2)

    expect(state.transcript).toEqual([
      expect.objectContaining({
        role: 'user',
        messageId: 'user-1',
        text: 'Continue the report.'
      })
    ])
    expect(state.restoration).toEqual({
      mode: 'loaded',
      truncated: true
    })
  })
})

function apply(
  state: ReturnType<typeof createWorkspaceAgentViewState>,
  event: WorkspaceAgentEventPayload,
  sequence: number
) {
  return reduceWorkspaceAgentView(state, {
    type: 'event',
    event: {
      ...event,
      sessionId: descriptor.id,
      sequence
    } as WorkspaceAgentEvent
  })
}
