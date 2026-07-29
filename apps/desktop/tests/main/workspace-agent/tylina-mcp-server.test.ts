import {
  Client,
  InMemoryTransport
} from '@modelcontextprotocol/client'
import { describe, expect, test, vi } from 'vitest'

import {
  createTylinaMcpServer
} from '../../../src/main/workspace-agent/tylina-mcp-server'
import type {
  TylinaMcpToolService
} from '../../../src/main/workspace-agent/tylina-mcp-tools'

describe('Tylina MCP server', () => {
  test('advertises and executes bounded read-only document tools', async () => {
    const tools = {
      workspaceInfo: vi.fn(async () => ({
        root: '/workspace',
        mainFile: 'main.typ',
        mainFileAvailable: true,
        sourceFileCount: 1,
        resourceFileCount: 0
      })),
      validateDocument: vi.fn(async () => ({
        valid: true,
        mainFile: 'main.typ'
      })),
      renderSummary: vi.fn(async () => ({
        valid: true,
        mainFile: 'main.typ',
        pageCount: 1,
        pages: [{ page: 1, width: 595, height: 842 }]
      })),
      dispose: vi.fn()
    } satisfies TylinaMcpToolService
    const server = createTylinaMcpServer({ tools, version: 'test' })
    const client = new Client({ name: 'test-client', version: 'test' })
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair()

    try {
      await Promise.all([
        server.connect(serverTransport),
        client.connect(clientTransport)
      ])
      const listed = await client.listTools()
      expect(listed.tools.map((tool) => tool.name)).toEqual([
        'tylina_workspace_info',
        'tylina_validate_document',
        'tylina_render_summary'
      ])
      expect(listed.tools[1]).toMatchObject({
        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false
        }
      })
      await expect(client.callTool({
        name: 'tylina_validate_document',
        arguments: {}
      })).resolves.toMatchObject({
        structuredContent: {
          valid: true,
          mainFile: 'main.typ'
        }
      })
      expect(tools.validateDocument).toHaveBeenCalledOnce()
    } finally {
      await client.close()
      await server.close()
    }
  })
})
