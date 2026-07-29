import { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type {
  TylinaMcpRenderPageResult,
  TylinaMcpToolService
} from './tylina-mcp-tools'
import {
  DEFAULT_MCP_PAGE_PPI,
  MAX_MCP_PAGE_PPI,
  MIN_MCP_PAGE_PPI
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
    'Compile the current main Typst document and return bounded structured diagnostics. ' +
      'Diagnostic file paths are workspace-relative and line/column positions are one-based.',
    () => tools.validateDocument()
  )
  registerTool(
    server,
    'tylina_render_summary',
    'Compile the current main Typst document and return page count and page sizes.',
    () => tools.renderSummary()
  )
  server.registerTool('tylina_render_page', {
    description:
      'Render one page of the current main Typst document as a PNG at an exact PPI.',
    inputSchema: z.object({
      page: z.number().int().min(1).describe('One-based page number.'),
      ppi: z.number()
        .int()
        .min(MIN_MCP_PAGE_PPI)
        .max(MAX_MCP_PAGE_PPI)
        .default(DEFAULT_MCP_PAGE_PPI)
        .describe('PNG resolution in pixels per inch.')
    }),
    annotations: readOnlyAnnotations(
      'Render one persisted Typst page as a PNG for visual inspection.'
    )
  }, async ({ page, ppi }) => createRenderedPageResult(
    await tools.renderPage({ page, ppi })
  ))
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
    annotations: readOnlyAnnotations(description)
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

function createRenderedPageResult(result: TylinaMcpRenderPageResult) {
  if (!result.valid) {
    return {
      content: [{
        type: 'text' as const,
        text: JSON.stringify(result)
      }],
      structuredContent: result
    }
  }
  const { pngBase64, ...metadata } = result
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(metadata)
      },
      {
        type: 'image' as const,
        data: pngBase64,
        mimeType: 'image/png'
      }
    ],
    structuredContent: metadata
  }
}

function readOnlyAnnotations(title: string) {
  return {
    title,
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false
  }
}
