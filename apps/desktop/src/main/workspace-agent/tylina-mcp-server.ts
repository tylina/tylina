import { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type {
  TylinaMcpToolService
} from './tylina-mcp-tools'

export function createTylinaMcpServer({
  tools,
  version
}: {
  tools: TylinaMcpToolService
  version: string
}): McpServer {
  const server = new McpServer(
    { name: 'tylina', version },
    {
      instructions:
        'Use these read-only tools to inspect and verify the current Tylina document. ' +
        'They always read the latest persisted workspace files.'
    }
  )
  registerTool(
    server,
    'tylina_workspace_info',
    'Inspect the current Tylina workspace and main document.',
    () => tools.workspaceInfo()
  )
  registerTool(
    server,
    'tylina_validate_document',
    'Compile the current main Typst document and return its validation result.',
    () => tools.validateDocument()
  )
  registerTool(
    server,
    'tylina_render_summary',
    'Compile the current main Typst document and return page count and page sizes.',
    () => tools.renderSummary()
  )
  return server
}

function registerTool(
  server: McpServer,
  name: string,
  description: string,
  execute: () => Promise<object>
): void {
  server.registerTool(name, {
    description,
    inputSchema: z.object({}),
    annotations: {
      title: description,
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    }
  }, async () => {
    const result = await execute()
    return {
      content: [{
        type: 'text' as const,
        text: JSON.stringify(result)
      }],
      structuredContent: result
    }
  })
}
