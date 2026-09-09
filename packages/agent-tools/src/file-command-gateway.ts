import type { WorkspaceFileCommand, WorkspaceFileCommandHandler } from '@tylina/editor-host/workspace-file-commands'
import { createWorkspaceFileToolRegistry } from './files'
import type { RegisteredTool, ToolRegistry } from './registry'

/** Every connected host uses the editor's canonical file transaction and durability receipt. */
export function registerWorkspaceFileCommandTools(registry: ToolRegistry, command: WorkspaceFileCommandHandler,
  mutated: () => void = () => undefined): void {
  for (const tool of createWorkspaceFileToolRegistry().tools()) registerFileCommand(registry, command, mutated, tool)
}

/** Native Agents own file I/O; persisting live editor state is still a Tylina capability. */
export function registerWorkspaceSaveCommand(registry: ToolRegistry, command: WorkspaceFileCommandHandler): void {
  const tool = createWorkspaceFileToolRegistry().tools().find(tool => tool.name === 'tylina_save_workspace')!
  registerFileCommand(registry, command, () => undefined, tool)
}

function registerFileCommand(registry: ToolRegistry, command: WorkspaceFileCommandHandler,
  mutated: () => void, tool: RegisteredTool): void {
  registry.registerTool(tool.name, tool, async (args, context) => {
    const data = await command({ kind: 'file-command', tool: tool.name as WorkspaceFileCommand['tool'], args }, context.signal)
    if (data.applied === true) mutated()
    return { structuredContent: data, content: [{ type: 'text', text: JSON.stringify(data) }] }
  })
}
