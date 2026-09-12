import { realpath, stat } from 'node:fs/promises'
import { resolve } from 'node:path'

import type {
  PersistedWorkspaceOpenResult,
  PersistedRecentEntryKind,
  PersistedWorkspaceRecord,
  PersistedWorkspaceSession
} from '@tylina/editor-host/workspace-persistence'
import type { WorkspacePersistenceService } from './workspace-persistence/service'

export interface AuthorizedWorkspaceGitRoot {
  /** The path exposed by the active workspace session. */
  workspaceRootPath: string
  /** The verified directory path passed to Node Git operations. */
  realRootPath: string
}

export interface WorkspaceGitAccess {
  service: WorkspacePersistenceService
  resolveRoot(requestedRootPath: unknown): Promise<AuthorizedWorkspaceGitRoot | null>
  runMutation<T>(root: AuthorizedWorkspaceGitRoot, action: () => Promise<T>): Promise<T>
  onWorkspaceChanged(handler: (previousRootPath: string | null) => void): () => void
}

export function createWorkspaceGitAccess(
  service: WorkspacePersistenceService
): WorkspaceGitAccess {
  let activeRoot: AuthorizedWorkspaceGitRoot | null = null
  let workspaceTransitionCount = 0
  let transitionQueue: Promise<void> = Promise.resolve()
  const pendingMutations = new Set<Promise<unknown>>()
  const changeHandlers = new Set<(previousRootPath: string | null) => void>()

  const runWorkspaceTransition = async <T>(action: () => Promise<T>): Promise<T> => {
    workspaceTransitionCount++
    const previousTransition = transitionQueue
    let releaseTransition!: () => void
    transitionQueue = new Promise<void>((resolveTransition) => { releaseTransition = resolveTransition })
    try {
      await previousTransition
      await Promise.all([...pendingMutations].map((operation) => operation.catch(() => undefined)))
      return await action()
    } finally {
      workspaceTransitionCount--
      releaseTransition()
    }
  }

  const updateRoot = async (
    next: { rootPath: string; recentEntryKind: PersistedRecentEntryKind; workspace: PersistedWorkspaceRecord } | null
  ): Promise<void> => {
    const previousRootPath = activeRoot?.workspaceRootPath ?? null
    const candidate = next && next.recentEntryKind === 'workspace' &&
      next.workspace.rootAccess === 'filesystem' &&
      resolve(next.rootPath) === resolve(next.workspace.rootPath)
      ? await resolveRealWorkspaceRoot(next.workspace.rootPath)
      : null
    activeRoot = candidate
    if (previousRootPath !== (candidate?.workspaceRootPath ?? null)) {
      for (const handler of changeHandlers) handler(previousRootPath)
    }
  }

  const admitOpenResult = async (result: PersistedWorkspaceOpenResult | null): Promise<void> => {
    if (!result) return
    await updateRoot({
      rootPath: result.recentEntry.rootPath,
      recentEntryKind: result.recentEntry.kind,
      workspace: result.workspace
    })
  }

  const wrapped: WorkspacePersistenceService = {
    ...service,
    async loadSession() {
      return runWorkspaceTransition(async () => {
        const session = await service.loadSession()
        await updateRoot(session ? resolveSessionWorkspace(session) : null)
        return session
      })
    },
    async openWorkspaceItem() {
      return runWorkspaceTransition(async () => {
        const result = await service.openWorkspaceItem()
        await admitOpenResult(result)
        return result
      })
    },
    async openWorkspaceFolder() {
      return runWorkspaceTransition(async () => {
        const result = await service.openWorkspaceFolder()
        await admitOpenResult(result)
        return result
      })
    },
    async openTypstFile() {
      return runWorkspaceTransition(async () => {
        const result = await service.openTypstFile()
        await admitOpenResult(result)
        return result
      })
    },
    async openTypstPath(path) {
      return runWorkspaceTransition(async () => {
        const result = await service.openTypstPath(path)
        await admitOpenResult(result)
        return result
      })
    },
    async openRecentEntry(entry) {
      return runWorkspaceTransition(async () => {
        const result = await service.openRecentEntry(entry)
        await admitOpenResult(result)
        return result
      })
    },
    async saveWorkspaceAs(request) {
      return runWorkspaceTransition(async () => {
        const result = await service.saveWorkspaceAs(request)
        if (result.status === 'saved') await admitOpenResult(result.result)
        return result
      })
    }
  }

  return {
    service: wrapped,
    async resolveRoot(requestedRootPath) {
      if (typeof requestedRootPath !== 'string' || !activeRoot) return null
      const authorizedRoot = activeRoot
      if (resolve(requestedRootPath) !== authorizedRoot.workspaceRootPath) return null
      const current = await resolveRealWorkspaceRoot(authorizedRoot.workspaceRootPath)
      if (activeRoot !== authorizedRoot) return null
      if (!current || current.realRootPath !== authorizedRoot.realRootPath) {
        activeRoot = null
        return null
      }
      return current
    },
    async runMutation(root, action) {
      const stillAuthorized = () => Boolean(
        activeRoot && activeRoot.workspaceRootPath === root.workspaceRootPath &&
        activeRoot.realRootPath === root.realRootPath
      )
      if (workspaceTransitionCount > 0 || !stillAuthorized()) {
        throw new Error('The workspace is changing. Retry the Git operation after it opens.')
      }
      let operation!: Promise<unknown>
      operation = Promise.resolve().then(() => {
        if (workspaceTransitionCount > 0 || !stillAuthorized()) {
          throw new Error('The workspace is changing. Retry the Git operation after it opens.')
        }
        return action()
      }).finally(() => pendingMutations.delete(operation))
      pendingMutations.add(operation)
      return operation as Promise<Awaited<ReturnType<typeof action>>>
    },
    onWorkspaceChanged(handler) {
      changeHandlers.add(handler)
      return () => changeHandlers.delete(handler)
    }
  }
}

function resolveSessionWorkspace(
  session: PersistedWorkspaceSession
): { rootPath: string; recentEntryKind: PersistedRecentEntryKind; workspace: PersistedWorkspaceRecord } | null {
  const rootPath = session.currentWorkspaceRootPath
  if (typeof rootPath !== 'string') return null
  const matchingRecentEntries = session.recentEntries.filter(
    (entry) => resolve(entry.rootPath) === resolve(rootPath)
  )
  if (matchingRecentEntries.length !== 1 || matchingRecentEntries[0]?.kind !== 'workspace') return null
  if (session.currentRecentEntryKind !== undefined && session.currentRecentEntryKind !== 'workspace') return null
  const workspaces = session.workspaces.filter(
    (workspace) => resolve(workspace.rootPath) === resolve(rootPath)
  )
  if (workspaces.length !== 1) return null
  return {
    rootPath,
    recentEntryKind: 'workspace',
    workspace: workspaces[0]
  }
}

async function resolveRealWorkspaceRoot(rootPath: string): Promise<AuthorizedWorkspaceGitRoot | null> {
  try {
    const realRootPath = await realpath(rootPath)
    if (!(await stat(realRootPath)).isDirectory()) return null
    return {
      workspaceRootPath: resolve(rootPath),
      realRootPath
    }
  } catch {
    return null
  }
}
