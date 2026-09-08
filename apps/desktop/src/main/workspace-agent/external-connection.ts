import type { McpServerStdio } from '@agentclientprotocol/sdk'
import { randomUUID } from 'node:crypto'
import { open, realpath, stat } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { readPersistedDraftWorkspaceId } from '@tylina/editor-host/virtual-workspace-path'
import type { ExternalAgentConnectionRequest } from '@tylina/editor-host/external-agent-connection'
import type { TylinaMcpRendererControl } from './tylina-mcp-renderer-control'
import { resolveWorkspaceAgentMainFilePath } from './tylina-mcp-launch'
import { TYLINA_MCP_CONTROL_ENV } from './tylina-mcp-app-control'

/** Private, explicitly exported grants; independent of built-in AI conversations. */
export function createExternalAgentConnections(options: {
  draftsDirPath: string
  rendererControl: TylinaMcpRendererControl
  launch(request: { cwd: string; workspaceIdentityPath: string; mainFilePath: string | null }): Promise<McpServerStdio>
  revoke(token: string): void
  choose(request: ExternalAgentConnectionRequest, connected: boolean): Promise<'export' | 'revoke' | 'cancel'>
  destination(): Promise<string | null>
}) {
  const grants = new Map<string, string>()
  let busy = false
  let disposed = false
  return {
    async manage(request: ExternalAgentConnectionRequest): Promise<void> {
      if (busy || disposed) return
      const identity = request?.workspaceRootPath
      if (typeof identity !== 'string' || !identity || identity.length > 8192) throw new Error('Invalid workspace')
      busy = true
      let provisionalToken: string | undefined
      try {
        const action = await options.choose(request, grants.has(identity))
        if (disposed || action === 'cancel') return
        if (action === 'revoke') {
          const token = grants.get(identity)
          if (token) options.revoke(token)
          grants.delete(identity)
          return
        }
        const destination = await options.destination()
        if (disposed || !destination) return
        // Never fall back to the home directory for an unavailable workspace.
        const draft = readPersistedDraftWorkspaceId(identity)
        if (!draft && !isAbsolute(identity)) throw new Error('Workspace is unavailable')
        const cwd = await realpath(draft ? join(options.draftsDirPath, draft) : identity)
        if (!(await stat(cwd)).isDirectory()) throw new Error('Workspace is unavailable')
        const current = await options.rendererControl.request({
          requestId: randomUUID(), workspaceIdentityPath: identity, kind: 'get-current-main-file'
        })
        if (current.kind !== 'get-current-main-file') throw new Error('Workspace is unavailable')
        if (disposed) return
        const definition = await options.launch({ cwd, workspaceIdentityPath: identity,
          mainFilePath: resolveWorkspaceAgentMainFilePath({ cwd, relativePath: current.mainFile }) })
        provisionalToken = definition.env.find((entry) => entry.name === TYLINA_MCP_CONTROL_ENV.token)?.value
        if (!provisionalToken) throw new Error('Missing connection grant')
        if (disposed) return
        const config = { mcpServers: { tylina: {
          type: 'stdio', command: definition.command, args: definition.args,
          env: Object.fromEntries(definition.env.map(({ name, value }) => [name, value])), cwd
        } } }
        // Create a new private file; never overwrite source or follow a symlink.
        const file = await open(destination, 'wx', 0o600)
        try { await file.writeFile(`${JSON.stringify(config, null, 2)}\n`, 'utf8') }
        finally { await file.close() }
        if (disposed) return
        const previous = grants.get(identity)
        if (previous) options.revoke(previous)
        grants.set(identity, provisionalToken)
        provisionalToken = undefined
      } finally {
        if (provisionalToken) options.revoke(provisionalToken)
        busy = false
      }
    },
    dispose() {
      disposed = true
      for (const token of grants.values()) options.revoke(token)
      grants.clear()
    }
  }
}
