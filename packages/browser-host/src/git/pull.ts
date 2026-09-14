import type {
  WorkspaceGitApi,
  WorkspaceGitPullPreview,
  WorkspaceGitPullSnapshot
} from '@tylina/editor-host/workspace-git'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { decodeEditableUtf8Text } from '@tylina/editor-host/workspace-text-content'
import { createWorkspacePathChild } from '@tylina/editor-host/workspace-path'
import { compareGitHubHead, commitGit, gitChanges, gitObject, gitTreeObjects, initializeGit,
  type GitHubRepositoryClient, type GitObject, type GitRepositoryState } from '@tylina/repository'
import type { RepositoryCheckout } from '@tylina/editor-host/workspace-address'
import type { GitTreeMerge } from '@tylina/repository/merge'
import type { BrowserWorkspaceStore } from '../workspace/store'
import type { createBrowserLifecycle } from '../lifecycle'
import { conflictingPaths } from '../workspace/model'
import { FILE_SIZE_LIMIT, WORKSPACE_FILE_LIMIT, WORKSPACE_SIZE_LIMIT } from '../workspace/bytes'
import { gitWorktree } from './worktree'
import { mergeInWorker } from './merge-client'
import { materializeGitFiles } from './materialize'
import { materializeSnapshotComparison } from './history'

interface PreparedPull {
  id: string
  state: GitRepositoryState
  workspace: PersistedWorkspaceRecord
  incoming: RepositoryCheckout
  merge: GitTreeMerge
  mode: 'forward' | 'merge' | 'keep'
  objects: Map<string, GitObject>
}

export function createGitPull(context: {
  store: BrowserWorkspaceStore
  lifecycle: ReturnType<typeof createBrowserLifecycle>
  client: GitHubRepositoryClient
  snapshot(root: string): PersistedWorkspaceRecord
  requireState(root: string, revision?: number): Promise<GitRepositoryState>
  readBlob(state: GitRepositoryState, oid: string, signal: AbortSignal): Promise<GitObject>
  mutate<T>(task: (signal: AbortSignal) => Promise<T>): Promise<T>
  changed(root: string): void
  signal: AbortSignal
}) {
  const { store, lifecycle, client, snapshot, requireState, mutate, changed } = context
  let prepared: PreparedPull | null = null
  const requirePlan = (id: string) => {
    if (!prepared || prepared.id !== id) throw new Error('This pull preview expired. Fetch the remote changes again.')
    snapshot(prepared.state.rootPath)
    return prepared
  }
  const read = async (plan: PreparedPull, oid: string, signal: AbortSignal) => {
    const object = plan.objects.get(oid) ?? await context.readBlob(plan.state, oid, signal)
    plan.objects.set(oid, object)
    return object.bytes
  }
  const assertUnchanged = (plan: PreparedPull) => {
    const current = snapshot(plan.state.rootPath)
    if (conflictingPaths(current, plan.workspace).length || JSON.stringify(current.folders ?? []) !== JSON.stringify(plan.workspace.folders ?? [])) {
      throw new Error('Your files changed after this preview. Commit your changes, then fetch again. Nothing was replaced.')
    }
    if (!lifecycle.canChangeWorkspace()) throw new Error('Finish the current composition or source draft before applying remote changes.')
    return current
  }
  const api: Pick<WorkspaceGitApi,
    'preparePull' | 'pullDiff' | 'pullSnapshot' | 'applyPull' | 'dismissPull'> = {
    preparePull(rootPath) { return mutate(async (signal): Promise<WorkspaceGitPullPreview | null> => {
      prepared = null
      const state = await requireState(rootPath)
      if (!state.remote) throw new Error('This workspace has no remote branch')
      if (state.remote.provider !== 'github') throw new Error('Pulling changes from this repository platform is not available yet')
      const workspace = snapshot(rootPath)
      const worktree = await gitWorktree(workspace, state, signal)
      if (gitChanges(state.head.files, state.index).length || gitChanges(state.index, worktree.files).length) {
        throw new Error('Commit your staged and working changes before pulling. Your files and index have been preserved.')
      }
      const revision = await client.resolve({ url: state.remote.url, ref: state.remote.ref }, signal)
      if (revision.commit === state.remote.commit) return null
      const comparison = await compareGitHubHead(client, state, revision, signal)
      const limits = { files: WORKSPACE_FILE_LIMIT, fileBytes: FILE_SIZE_LIMIT, totalBytes: WORKSPACE_SIZE_LIMIT }
      const incoming = await client.checkout(revision, limits, signal)
      const mode = comparison.comparedHead ? comparison.status === 'behind' ? 'keep'
        : comparison.status === 'diverged' ? 'merge' : 'forward' : 'merge'
      const plan: PreparedPull = { id: crypto.randomUUID(), state, workspace, incoming: incoming.checkout, mode,
        merge: { files: mode === 'keep' ? state.head.files : incoming.checkout.files, objects: [], conflicts: [] }, objects: new Map() }
      const cache = async (files: { bytes: Uint8Array<ArrayBuffer> }[]) => {
        for (const file of files) { signal.throwIfAborted(); const object = await gitObject('blob', file.bytes); plan.objects.set(object.oid, object) }
      }
      await cache(incoming.files)
      if (mode === 'merge') {
        let base = state.remote.files
        if (comparison.base !== state.remote.commit) {
          const ancestor = await client.checkout(await client.resolve({ url: state.remote.url, ref: comparison.base }, signal), limits, signal)
          base = ancestor.checkout.files
          await cache(ancestor.files)
        }
        plan.merge = await mergeInWorker({ base, local: state.head.files, remote: incoming.checkout.files }, (oid) => read(plan, oid, signal), signal)
        plan.merge.objects.forEach((object) => plan.objects.set(object.oid, object))
      }
      signal.throwIfAborted()
      await requireState(rootPath, state.revision)
      snapshot(rootPath)
      prepared = plan
      const conflictPaths = new Set(plan.merge.conflicts.flatMap((conflict) => [conflict.path, ...conflict.local.map((file) => file.path)]))
      return { id: plan.id, rootPath, remoteCommit: revision.commit, mergeCommit: mode === 'merge',
        changes: gitChanges(state.head.files, plan.merge.files).filter((change) => !conflictPaths.has(change.path)),
        conflicts: plan.merge.conflicts.map(({ path, kind, base, local, remote }) => ({ path, kind,
          base: base.map((file) => file.path), local: local.map((file) => file.path), remote: remote.map((file) => file.path) })) }
    }) },
    async pullDiff({ id, path, side = 'remote' }) {
      const plan = requirePlan(id), signal = context.signal
      const conflict = plan.merge.conflicts.find((item) => item.path === path || [...item.local, ...item.remote, ...item.base].some((file) => file.path === path))
      const beforeFile = plan.state.head.files.find((file) => file.path === path)
      const afterFile = (conflict ? conflict[side] : plan.merge.files).find((file) => file.path === path)
      const content = async (oid?: string) => {
        if (!oid) return null
        const bytes = await read(plan, oid, signal)
        return { text: decodeEditableUtf8Text(bytes, path), size: bytes.length }
      }
      const [before, after] = await Promise.all([content(beforeFile?.sha), content(afterFile?.sha)])
      return { path, before, after, suggestion: conflict?.suggestion }
    },
    async pullSnapshot({ id }): Promise<WorkspaceGitPullSnapshot> {
      const plan = requirePlan(id), signal = context.signal
      const previewTreeOid = (await gitTreeObjects(plan.merge.files)).tree
      const comparison = await materializeSnapshotComparison({
        beforeOid: plan.state.head.commit,
        before: plan.state.head.files,
        // A diverged preview is neither the incoming commit nor a final merge
        // commit. Key compilation by the exact conflict-free preview tree.
        afterOid: previewTreeOid,
        after: plan.merge.files,
        readBlob: (oid) => read(plan, oid, signal),
        signal
      })
      return { comparison, repositoryPathPrefix: '' }
    },
    applyPull({ id, choices, author }) { return mutate(async (signal) => {
      const plan = requirePlan(id), rootPath = plan.state.rootPath
      await requireState(rootPath, plan.state.revision)
      assertUnchanged(plan)
      const { resolveGitTreeMerge } = await import('@tylina/repository/merge')
      const resolved = await resolveGitTreeMerge(plan.merge, choices)
      resolved.objects.forEach((object) => plan.objects.set(object.oid, object))
      const current = assertUnchanged(plan)
      const workspace = await materializeGitFiles(current, plan.state.head.files, resolved.files, (oid) => read(plan, oid, signal), signal)
      const result = plan.mode === 'merge'
        ? await commitGit({ ...plan.state, remote: plan.incoming, index: resolved.files }, `Merge ${plan.incoming.ref} from ${plan.incoming.url}`, author, Math.floor(Date.now() / 1000), plan.incoming.commit)
        : { state: plan.mode === 'forward' ? { ...initializeGit(rootPath, plan.incoming), revision: plan.state.revision + 1 }
          : { ...plan.state, remote: plan.incoming, revision: plan.state.revision + 1 }, objects: [] }
      result.objects.forEach((object) => plan.objects.set(object.oid, object))
      if (!await lifecycle.save()) throw new Error('Save the workspace before applying the pull')
      assertUnchanged(plan)
      signal.throwIfAborted()
      await store.database.transaction(async (transaction) => {
        const state = await transaction.readGit(rootPath), stored = await transaction.readWorkspace(rootPath), address = await transaction.readAddress(rootPath)
        if (!state || !stored || !address || state.revision !== plan.state.revision) throw new Error('Git changed in another tab. Fetch again before applying.')
        if (conflictingPaths(stored, current).length || JSON.stringify(stored.folders ?? []) !== JSON.stringify(current.folders ?? [])) {
          throw new Error('Another tab changed the workspace. Its edits were preserved; fetch again before applying.')
        }
        const latest = assertUnchanged(plan)
        workspace.mainFilePath = latest.mainFilePath && workspace.files[latest.mainFilePath] ? latest.mainFilePath : null
        workspace.activeSourceFilePath = latest.activeSourceFilePath && workspace.files[latest.activeSourceFilePath] ? latest.activeSourceFilePath : workspace.mainFilePath
        workspace.documentFileNavigationPolicy = latest.documentFileNavigationPolicy
        signal.throwIfAborted()
        transaction.writeWorkspace(workspace)
        transaction.writeGit(result.state)
        plan.objects.forEach((object) => transaction.writeGitObject(rootPath, object))
        transaction.writeAddress({ ...address, checkout: plan.incoming })
      })
      prepared = null
      const paths = gitChanges(plan.state.head.files, resolved.files).map(({ path }) => createWorkspacePathChild({ rootPath, relativePath: path }))
      store.notifyExternalChange({ rootPath, changedPaths: paths,
        ...(current.mainFilePath !== workspace.mainFilePath ? { mainFilePath: workspace.mainFilePath } : {}) })
      changed(rootPath)
    }) },
    dismissPull({ id }) { if (prepared?.id === id) prepared = null }
  }
  return { api, reset() { prepared = null } }
}
