import { createWorkspaceFileToolRegistry } from '@tylina/agent-tools/files'
import type { WorkspaceFileCommand } from '@tylina/editor-host/workspace-file-commands'
import { McpServer } from '@modelcontextprotocol/server'
import { createTylinaToolRegistry } from '@tylina/agent-tools/catalog'
import { createTylinaCommandRegistry } from '@tylina/agent-tools/commands'
import { createTylinaMcpSessionInstructions } from '@tylina/agent-tools/instructions'
import type { TylinaMcpToolService } from '@tylina/agent-tools/contracts'
export { TYLINA_MCP_TOOLS, TYLINA_MCP_TOOL_NAMES } from '@tylina/agent-tools/catalog'
export { createTylinaMcpSessionInstructions } from '@tylina/agent-tools/instructions'

export function createTylinaMcpServer({ tools, version, coreSkillInstructions }: {
  tools: TylinaMcpToolService; version: string; coreSkillInstructions: string
}): McpServer {
  const server = new McpServer({ name: 'tylina', version }, {
    instructions: createTylinaMcpSessionInstructions(coreSkillInstructions)
  })
  const operations = createTylinaToolRegistry(tools)
  if (tools.fileCommand) for (const tool of createWorkspaceFileToolRegistry().tools()) {
    operations.registerTool(tool.name, tool, async (args, context) => {
      const data = await tools.fileCommand!({ kind: 'file-command', tool: tool.name as WorkspaceFileCommand['tool'], args }, context.signal)
      return { structuredContent: data, content: [{ type: 'text', text: JSON.stringify(data) }] }
    })
  }
  const commands = createTylinaCommandRegistry(operations.definitions(), operations.call.bind(operations))
  for (const tool of commands.tools()) {
    server.registerTool(tool.name, { description: tool.description,
      inputSchema: tool.inputSchema, annotations: tool.annotations },
    async (input, context) => {
      const result = await tool.execute(input, { signal: context.mcpReq.signal })
      return { ...result, structuredContent: result.structuredContent as Record<string, unknown> | undefined }
    })
  }
  return server
}
