import type {
  WorkspaceAgentSessionDescriptor
} from '@tylina/editor-host/workspace-agent'
import { copyWorkspaceAgentUsage } from './usage'

export function copyWorkspaceAgentSessionDescriptor(
  descriptor: WorkspaceAgentSessionDescriptor
): WorkspaceAgentSessionDescriptor {
  return {
    ...descriptor,
    authMethods: descriptor.authMethods.map((method) => ({ ...method })),
    capabilities: { ...descriptor.capabilities },
    configOptions: [...descriptor.configOptions],
    commands: descriptor.commands.map((command) => ({ ...command })),
    usage: copyWorkspaceAgentUsage(descriptor.usage),
    restoration: descriptor.restoration
      ? { ...descriptor.restoration }
      : null
  }
}
