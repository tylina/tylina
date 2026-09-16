import type { WorkspaceFileCommand, WorkspaceFileCommandHandler } from '@tylina/editor-host/workspace-file-commands'
import {
  createWorkspaceFileToolRegistry,
  registerWorkspaceSaveTool
} from './files'
import type { RegisteredTool, ToolRegistry } from './registry'

export interface TylinaMcpPublicationReceipt {
  applied: true
  saved: boolean
  persistenceError?: string
}

/** Keep the internal CAS/version receipt behind the host boundary. */
export function toTylinaMcpPublicationReceipt(
  value: Record<string, unknown>
): TylinaMcpPublicationReceipt {
  if (value.applied !== true || typeof value.saved !== 'boolean') {
    throw new Error('The editor returned an invalid publication receipt')
  }
  return {
    applied: true,
    saved: value.saved,
    ...(typeof value.persistenceError === 'string'
      ? { persistenceError: value.persistenceError.slice(0, 8_192) }
      : {})
  }
}

/** Every connected host uses the editor's canonical file transaction and durability receipt. */
export function registerWorkspaceFileCommandTools(registry: ToolRegistry, command: WorkspaceFileCommandHandler,
  mutated: () => void = () => undefined): void {
  for (const tool of createWorkspaceFileToolRegistry().tools()) registerFileCommand(registry, command, mutated, tool)
}

/** Native Agents own file I/O; persisting live editor state is still a Tylina capability. */
export function registerWorkspaceSaveCommand(registry: ToolRegistry, command: WorkspaceFileCommandHandler): void {
  registerWorkspaceSaveTool(registry, async (signal) => {
    const data = await command({
      kind: 'file-command',
      tool: 'tylina_save_workspace',
      args: {}
    }, signal)
    return data
  })
}

function registerFileCommand(registry: ToolRegistry, command: WorkspaceFileCommandHandler,
  mutated: () => void, tool: RegisteredTool): void {
  registry.registerTool(tool.name, tool, async (args, context) => {
    const data = await command({ kind: 'file-command', tool: tool.name as WorkspaceFileCommand['tool'], args }, context.signal)
    if (data.applied === true) mutated()
    return { structuredContent: data, content: [{ type: 'text', text: JSON.stringify(data) }] }
  })
}
