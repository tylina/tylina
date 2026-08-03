import type { SessionUpdate } from '@agentclientprotocol/sdk'
import { describe, expect, test } from 'vitest'

import {
  projectWorkspaceAgentToolDetails
} from '../../../src/main/workspace-agent/tool-details'

describe('workspace Agent tool details', () => {
  test('projects bounded ACP input, content, and output for disclosure', () => {
    const update = {
      sessionUpdate: 'tool_call_update',
      toolCallId: 'tool-1',
      rawInput: {
        path: '/workspace/main.typ',
        page: 2,
        _meta: { internal: true }
      },
      content: [{
        type: 'content',
        content: { type: 'text', text: 'Rendered page 2' }
      }],
      rawOutput: { status: 'ok' }
    } satisfies SessionUpdate

    expect(projectWorkspaceAgentToolDetails(update)).toEqual({
      input: '{\n  "path": "/workspace/main.typ",\n  "page": 2\n}',
      content: 'Rendered page 2',
      output: '{\n  "status": "ok"\n}'
    })
  })

  test('does not forward unbounded raw strings to renderer state', () => {
    const details = projectWorkspaceAgentToolDetails({
      sessionUpdate: 'tool_call',
      toolCallId: 'tool-1',
      title: 'Large result',
      rawOutput: { text: 'x'.repeat(100_000) }
    })

    expect(details?.output?.length).toBeLessThanOrEqual(16 * 1024)
    expect(details?.output).toContain('…')
  })
})
