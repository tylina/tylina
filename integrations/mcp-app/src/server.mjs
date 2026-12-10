import { McpServer, fromJsonSchema } from '@modelcontextprotocol/server'
import { registerAppTool, registerAppResource, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server'
import { z } from 'zod'
import packageMetadata from '../package.json' with { type: 'json' }

export const VIEW_URI = 'ui://tylina/document-preview-v1.html'
const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
const ui = (visibility) => ({ ui: { resourceUri: VIEW_URI, visibility } })
const fail = (text) => ({ isError: true, content: [{ type: 'text', text }] })

/** Preserve the text gateway; the standard UI is an additive adapter over the same commands. */
export function createServerFactory(commands, html, endpoint, lifetime) {
  let active = 0
  async function invoke(command, args, context) {
    if (active >= 16) return fail('Too many pending Tylina commands.')
    if (Buffer.byteLength(JSON.stringify(args ?? {})) > 512 * 1024) return fail('Command input exceeds 512 KiB.')
    const signal = AbortSignal.any([lifetime.signal, context.mcpReq.signal])
    active++
    try {
      signal.throwIfAborted()
      return await commands.execute(command, args, { signal })
    } catch {
      return fail(signal.aborted ? 'Tylina command cancelled.' : 'Tylina command failed. Check the connection and current document.')
    } finally { active-- }
  }
  const inputSchema = fromJsonSchema(endpoint.tool.inputSchema)
  return () => {
    const server = new McpServer({ name: 'tylina-mcp', version: packageMetadata.version }, {
      instructions: (endpoint.instructions ?? '') + '\nFor hosts with MCP Apps, call tylina_open_document to display the current document. The existing tylina command gateway remains available.'
    })
    server.registerTool('tylina', {
      description: endpoint.tool.description, annotations: endpoint.tool.annotations, inputSchema
    }, (input, context) => invoke(input.command, input.args, context))
    registerAppResource(server, 'Tylina document preview', VIEW_URI, {
      mimeType: RESOURCE_MIME_TYPE, _meta: { ui: { prefersBorder: true } }
    }, async () => ({ contents: [{
      uri: VIEW_URI, mimeType: RESOURCE_MIME_TYPE, text: html,
      _meta: { ui: { csp: { connectDomains: [], resourceDomains: [], frameDomains: [] }, prefersBorder: true } }
    }] }))
    registerAppTool(server, 'tylina_open_document', {
      title: 'Open Tylina document',
      description: 'Open an interactive preview of the current Typst document in a compatible MCP Apps host. Displays rendered pages, compiler diagnostics, and a user-initiated PDF export.',
      inputSchema: z.object({}).strict(), annotations: readOnly, _meta: ui(['model'])
    }, async (_, context) => invoke('render.summary', {}, context))
    registerAppTool(server, 'tylina_preview_action', {
      title: 'Read document preview',
      description: 'Refresh the current document summary, render one page, or validate compilation.',
      inputSchema: z.discriminatedUnion('action', [
        z.object({ action: z.literal('summary') }).strict(),
        z.object({ action: z.literal('page'), page: z.number().int().min(1).max(100000), ppi: z.number().int().min(36).max(144) }).strict(),
        z.object({ action: z.literal('validate') }).strict()
      ]),
      annotations: readOnly, _meta: ui(['app'])
    }, async (request, context) => {
      switch (request.action) {
        case 'summary': return invoke('render.summary', {}, context)
        case 'validate': return invoke('document.validate', {}, context)
        case 'page': return invoke('render.page', { page: request.page, ppi: request.ppi }, context)
      }
      return fail('Unknown preview action.')
    })
    registerAppTool(server, 'tylina_export_pdf', {
      title: 'Export a PDF',
      description: 'Export the current Typst document to a new workspace-relative PDF file. Does not overwrite an existing file.',
      inputSchema: z.object({
        destination: z.string().min(5).max(1024).refine(isPdfPath, 'Use a canonical workspace-relative .pdf path')
      }).strict(),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      _meta: ui(['app'])
    }, ({ destination }, context) => invoke('document.export', { format: 'pdf', destination, overwrite: false }, context))
    return server
  }
}

function isPdfPath(path) {
  return path.toLowerCase().endsWith('.pdf') && !/[\\:\x00-\x1f]/.test(path)
    && path.split('/').every((part) => part && part !== '.' && part !== '..')
}
