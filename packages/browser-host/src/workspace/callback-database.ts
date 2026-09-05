import type { PersistedWorkspaceRecord, WorkspaceSessionSaveRequest } from '@tylina/editor-host/workspace-persistence'
import type { BrowserWorkspaceDatabase } from './database'

/** Host acknowledgment is the commit boundary. Failed callbacks never advance a baseline. */
export function createCallbackWorkspaceDatabase(initial: {
  workspace: PersistedWorkspaceRecord
  session: WorkspaceSessionSaveRequest
  onSave(workspace: PersistedWorkspaceRecord): Promise<void>
}): BrowserWorkspaceDatabase {
  let workspace = structuredClone(initial.workspace)
  let session = structuredClone(initial.session)
  let tail = Promise.resolve()
  let closed = false
  const requireOpen = () => { if (closed) throw new Error('The embedded workspace was disposed') }
  const requireRoot = (root: string) => {
    if (root !== workspace.rootPath) throw new Error('This embedding owns one workspace. Open another through the host.')
  }
  return {
    async readWorkspace(root) { requireOpen(); return root === workspace.rootPath ? structuredClone(workspace) : null },
    async readSession() { requireOpen(); return structuredClone(session) },
    transaction<T>(update: Parameters<BrowserWorkspaceDatabase['transaction']>[0]): Promise<T> {
      const result = tail.then(async () => {
        requireOpen()
        let nextWorkspace = structuredClone(workspace)
        let nextSession = structuredClone(session)
        let written = false
        const value = await update({
          async readWorkspace(root) { return root === nextWorkspace.rootPath ? structuredClone(nextWorkspace) : null },
          async hasWorkspace(root) { return root === nextWorkspace.rootPath },
          writeWorkspace(next) { requireRoot(next.rootPath); nextWorkspace = structuredClone(next); written = true },
          removeWorkspace() { throw new Error('Remove the embedding through its host') },
          async readSession() { return structuredClone(nextSession) },
          writeSession(next) { requireRoot(next.currentWorkspace.workspaceRootPath); nextSession = structuredClone(next) }
        })
        if (written) await initial.onSave(structuredClone(nextWorkspace))
        requireOpen()
        workspace = nextWorkspace
        session = nextSession
        return value as T
      })
      tail = result.then(() => undefined, () => undefined)
      return result
    },
    close() { closed = true }
  }
}
