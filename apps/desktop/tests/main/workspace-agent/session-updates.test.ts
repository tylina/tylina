import { expect, test, vi } from 'vitest'

import {
  handleWorkspaceAgentSessionUpdate,
  type WorkspaceAgentEventPayload,
  type WorkspaceAgentSessionUpdateTarget
} from '../../../src/main/workspace-agent/session-updates'

test('publishes canonical Tylina receipts separately from readable tool details', () => {
  const events: WorkspaceAgentEventPayload[] = []
  const target: WorkspaceAgentSessionUpdateTarget = {
    send: (event) => events.push(event),
    setTitle: vi.fn(),
    setConfigOptions: vi.fn(),
    setCommands: vi.fn(),
    setUsage: vi.fn()
  }

  handleWorkspaceAgentSessionUpdate({
    sessionUpdate: 'tool_call',
    toolCallId: 'render-page',
    title: 'Render page',
    status: 'in_progress',
    rawInput: {
      server: 'Tylina',
      tool: 'tylina',
      arguments: { command: 'render.page', args: { page: 1, ppi: 144 } }
    }
  }, target)
  handleWorkspaceAgentSessionUpdate({
    sessionUpdate: 'tool_call_update',
    toolCallId: 'render-page',
    status: 'completed',
    rawOutput: {
      result: {
        content: [{
          type: 'text',
          text: 'Rendered main.typ page 1 at 144 PPI.'
        }],
        structuredContent: {
          mainFile: 'main.typ',
          page: 1,
          ppi: 144,
          imageSizePixels: { width: 1191, height: 839 }
        }
      }
    }
  }, target)

  expect(events).toEqual([
    expect.objectContaining({
      status: 'in_progress',
      receipt: {
        command: 'render.page',
        args: { page: 1, ppi: 144 }
      }
    }),
    expect.objectContaining({
      status: 'completed',
      receipt: {
        structuredContent: {
          mainFile: 'main.typ',
          page: 1,
          ppi: 144,
          imageSizePixels: { width: 1191, height: 839 }
        }
      },
      details: {
        output: 'Rendered main.typ page 1 at 144 PPI.'
      }
    })
  ])
})
