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
  test('displays MCP content without escaped envelopes, repeated metadata or image base64', () => {
    const image = 'imageBase64'.repeat(100)
    const details = projectWorkspaceAgentToolDetails({
      sessionUpdate: 'tool_call_update', toolCallId: 'page',
      rawInput: { server: 'Tylina', tool: 'tylina', arguments: { command: 'render.page', args: { page: 1 } } },
      rawOutput: { result: { content: [
        { type: 'text', text: 'Page 1 of main.typ' },
        { type: 'image', data: image, mimeType: 'image/png' }
      ], structuredContent: { repeated: true } }, error: null }
    })
    expect(details?.input).toBe(JSON.stringify({ command: 'render.page', args: { page: 1 } }, null, 2))
    expect(details?.output).toBe('Page 1 of main.typ\n\nImage · image/png')
    expect(JSON.stringify(details)).not.toContain(image)
  })

  test('keeps errors when unwrapping MCP results', () => {
    expect(projectWorkspaceAgentToolDetails({
      sessionUpdate: 'tool_call_update', toolCallId: 'failed',
      rawOutput: { result: { isError: true, content: [] }, error: 'Disconnected' }
    })?.output).toBe('Disconnected')
  })

})
