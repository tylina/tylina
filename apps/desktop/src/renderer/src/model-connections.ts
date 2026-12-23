import type { AgentModelConnectionsApi } from '@tylina/editor-host/agent-models'
import type { DesktopModelConnectionsBridge, DesktopTylinaApi } from '../../model-connections-bridge'

export function createDesktopModelConnectionsApi(bridge: DesktopModelConnectionsBridge): AgentModelConnectionsApi {
  return {
    list: bridge.list, save: bridge.save, remove: bridge.remove, forgetKey: bridge.forgetKey, onChanged: bridge.onChanged,
    async models(input, signal) {
      signal?.throwIfAborted()
      const id = crypto.randomUUID()
      const cancel = () => { void bridge.cancel(id).catch(() => undefined) }
      signal?.addEventListener('abort', cancel, { once: true })
      try {
        const result = await bridge.models(input, id)
        signal?.throwIfAborted()
        return result
      } finally { signal?.removeEventListener('abort', cancel) }
    }
  }
}

export function withDesktopModelConnections(api: DesktopTylinaApi) {
  return { ...api, workspaceAgent: { ...api.workspaceAgent,
    configuration: { agentProcesses: true, mcpProcesses: true },
    modelConnections: createDesktopModelConnectionsApi(api.modelConnectionsBridge) } }
}
