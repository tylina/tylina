import type { GitObject, GitRepositoryState } from '@tylina/repository'
import type { WorkspaceAddressRecord } from '@tylina/editor-host/workspace-address'
import type { PersistedWorkspaceRecord, WorkspaceSessionSaveRequest } from '@tylina/editor-host/workspace-persistence'
import type { BrowserWorkspaceDatabase } from './database'
import { validateWorkspace } from './model'
import type { EmbeddedWorkspaceRevision, EmbeddedWorkspaceSaveResult } from '@tylina/editor-host/embedded-workspace'

export interface CallbackWorkspaceDatabase extends BrowserWorkspaceDatabase {
  /** Admit an already persisted host snapshot; the caller then notifies the shared external-edit coordinator. */
  refresh(workspace: PersistedWorkspaceRecord, revision: EmbeddedWorkspaceRevision): Promise<{
    before: PersistedWorkspaceRecord; workspace: PersistedWorkspaceRecord
  }>
}

function requireRevision(value: unknown): asserts value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 256) throw new Error('Invalid host workspace revision')
}

/** Host acknowledgment is the commit boundary. Failed callbacks never advance a baseline. */
export function createCallbackWorkspaceDatabase(initial: {
  workspace: PersistedWorkspaceRecord
  session: WorkspaceSessionSaveRequest
  revision?: string
  onSave(workspace: PersistedWorkspaceRecord, context: { revision?: string }): Promise<EmbeddedWorkspaceSaveResult | void>
}): CallbackWorkspaceDatabase {
  let git: GitRepositoryState | null = null
  let objects = new Map<string, GitObject>()
  let address: WorkspaceAddressRecord = { rootPath: initial.workspace.rootPath, id: crypto.randomUUID() }
  let workspace = structuredClone(initial.workspace)
  let session = structuredClone(initial.session)
  let revision = initial.revision
  if (revision !== undefined) requireRevision(revision)
  let tail = Promise.resolve()
  let closed = false
  const requireOpen = () => { if (closed) throw new Error('The embedded workspace was disposed') }
  const requireRoot = (root: string) => {
    if (root !== workspace.rootPath) throw new Error('This embedding owns one workspace. Open another through the host.')
  }
  const serialize = <T>(action: () => Promise<T>): Promise<T> => {
    const result = tail.then(async () => { requireOpen(); return action() })
    tail = result.then(() => undefined, () => undefined)
    return result
  }
  return {
    async readGit(root) { requireOpen(); return root === workspace.rootPath ? structuredClone(git) : null },
    async readGitObject(root, oid) { requireOpen(); return root === workspace.rootPath ? structuredClone(objects.get(oid) ?? null) : null },
    async readAddress(root) { requireOpen(); return root === address.rootPath ? structuredClone(address) : null },
    async findAddress(index, value) { requireOpen(); return address[index] === value ? structuredClone(address) : null },
    async readWorkspace(root) { requireOpen(); return root === workspace.rootPath ? structuredClone(workspace) : null },
    async readSession() { requireOpen(); return structuredClone(session) },
    refresh(next, update) {
      const snapshot = structuredClone(next)
      const versions = { ...update }
      return serialize(async () => {
        if (revision === undefined) throw new Error('External refresh requires versioned host persistence')
        requireRevision(versions.revision)
        if (versions.expectedRevision !== revision || versions.revision === revision) throw new Error('The host workspace revision changed; read the latest host snapshot')
        requireRoot(snapshot.rootPath)
        validateWorkspace(snapshot)
        const before = structuredClone(workspace)
        snapshot.diskRevision = crypto.randomUUID()
        workspace = snapshot
        revision = versions.revision
        return { before, workspace: structuredClone(workspace) }
      })
    },
    transaction<T>(update: Parameters<BrowserWorkspaceDatabase['transaction']>[0]): Promise<T> {
      return serialize(async () => {
        let nextAddress = structuredClone(address)
        let nextWorkspace = structuredClone(workspace)
        let nextSession = structuredClone(session)
        let nextGit = structuredClone(git)
        const nextObjects = new Map(objects)
        let written = false
        const value = await update({
          async readGit(root) { return root === workspace.rootPath ? structuredClone(nextGit) : null },
          writeGit(next) { requireRoot(next.rootPath); nextGit = structuredClone(next) },
          async readGitObject(root, oid) { return root === workspace.rootPath ? structuredClone(nextObjects.get(oid) ?? null) : null },
          writeGitObject(root, object) { requireRoot(root); nextObjects.set(object.oid, structuredClone(object)) },
          async readAddress(root) { return root === nextAddress.rootPath ? structuredClone(nextAddress) : null },
          writeAddress(next) { requireRoot(next.rootPath); nextAddress = structuredClone(next) },
          async readWorkspace(root) { return root === nextWorkspace.rootPath ? structuredClone(nextWorkspace) : null },
          async hasWorkspace(root) { return root === nextWorkspace.rootPath },
          writeWorkspace(next) { requireRoot(next.rootPath); nextWorkspace = structuredClone(next); written = true },
          removeWorkspace() { throw new Error('Remove the embedding through its host') },
          async readSession() { return structuredClone(nextSession) },
          writeSession(next) { requireRoot(next.currentWorkspace.workspaceRootPath); nextSession = structuredClone(next) }
        })
        let nextRevision = revision
        if (written) {
          const acknowledgment = await initial.onSave(structuredClone(nextWorkspace), { revision })
          if (revision !== undefined) {
            requireRevision(acknowledgment?.revision)
            nextRevision = acknowledgment.revision
          }
        }
        requireOpen()
        git = nextGit
        objects = nextObjects
        address = nextAddress
        workspace = nextWorkspace
        session = nextSession
        revision = nextRevision
        return value as T
      })
    },
    close() { closed = true }
  }
}
