import { registerWorkspaceSaveCommand } from '@tylina/agent-tools/file-command-gateway'
import { McpServer } from '@modelcontextprotocol/server'
import { createTylinaToolRegistry } from '@tylina/agent-tools/catalog'
import { createTylinaCommandRegistry } from '@tylina/agent-tools/commands'
import { createTylinaMcpSessionInstructions } from '@tylina/agent-tools/instructions'
import type { TylinaMcpToolService } from '@tylina/agent-tools/contracts'
export { TYLINA_MCP_TOOLS, TYLINA_MCP_TOOL_NAMES } from '@tylina/agent-tools/catalog'
export { createTylinaMcpSessionInstructions } from '@tylina/agent-tools/instructions'

export function createTylinaMcpServer({
  tools,
  version,
  coreSkillInstructions,
  listBundledSkills,
  listSkills
}: {
  tools: TylinaMcpToolService
  version: string
  coreSkillInstructions: string
  listBundledSkills?: () => Promise<Array<{
    id: string
    path: string
    description: string
  }>>
  listSkills?: () => Promise<Array<{
    id: string
    scope: 'user' | 'workspace'
    path: string
    description: string
  }>>
}): McpServer {
  const server = new McpServer({ name: 'tylina', version }, {
    instructions: createTylinaMcpSessionInstructions(coreSkillInstructions)
  })
  const operations = createTylinaToolRegistry(tools)
  if (tools.fileCommand) registerWorkspaceSaveCommand(operations, tools.fileCommand.bind(tools))
  const commands = createTylinaCommandRegistry(
    operations.definitions(),
    operations.call.bind(operations),
    { listBundledSkills, listSkills }
  )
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
