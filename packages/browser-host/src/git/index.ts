import { isLightweightCheckout } from '../workspace/remote-files'
import type { WorkspaceGitApi, WorkspaceGitStatus } from '@tylina/editor-host/workspace-git'
import { decodeEditableUtf8Text } from '@tylina/editor-host/workspace-text-content'
import { GitHubRepositoryClient, initializeGit, gitChanges, stageGit, unstageGit, commitGit, gitObject,
  RepositoryReader, pushGitHub, type GitObject, type GitRepositoryState } from '@tylina/repository'
import type { BrowserWorkspaceStore } from '../workspace/store'
import type { createBrowserLifecycle } from '../lifecycle'
import { createEvent } from '../events'
import { FILE_SIZE_LIMIT } from '../workspace/bytes'
import { gitWorktree } from './worktree'
import { createGitHubAccount } from './account'
import { createGitPull } from './pull'
import { createGitHistory } from './history'

export function createBrowserGit(store: BrowserWorkspaceStore, lifecycle: ReturnType<typeof createBrowserLifecycle>, storageName: string) {
  const show = createEvent(), change = createEvent<string>()
  const channel = new BroadcastChannel(`${storageName}:git`)
  channel.onmessage = ({ data }) => { if (typeof data === 'string') change.emit(data) }
  const account = createGitHubAccount(storageName, () => { const root = lifecycle.location()?.rootPath; if (root) change.emit(root) })
  const client = new GitHubRepositoryClient(undefined, account.credentials)
  const reader = new RepositoryReader(client)
  let operation: AbortController | null = null
  let openBranch: ((url: string, branch: string, signal: AbortSignal, provider: 'github' | 'gitlab') => Promise<boolean>) | undefined
  const lifetime = new AbortController()
  let previousRoot = lifecycle.location()?.rootPath
  const unsubscribe = lifecycle.subscribeWorkspace((workspace) => {
    if (previousRoot !== workspace.rootPath) { operation?.abort(); pull.reset(); previousRoot = workspace.rootPath }
    change.emit(workspace.rootPath)
  })
  const changed = (root: string) => { change.emit(root); channel.postMessage(root) }
  const authorKey = `${storageName}:git-author`
  const readState = async (rootPath: string): Promise<GitRepositoryState | null> => {
    const state = await store.database.readGit(rootPath)
    if (state) return state
    const address = await store.database.readAddress(rootPath)
    if (!address?.checkout || isLightweightCheckout(address.checkout)) return null
    // Upgrade an existing remote working copy without treating edited bytes as the checkout baseline.
    return store.database.transaction(async (store) => {
      const current = await store.readGit(rootPath)
      if (current) return current
      if (!await store.hasWorkspace(rootPath)) throw new Error('The workspace no longer exists')
      const next = initializeGit(rootPath, address.checkout!)
      store.writeGit(next)
      return next
    })
  }
  const requireState = async (root: string, revision?: number) => {
    const state = await readState(root)
    if (!state) throw new Error('Initialize Git for this workspace first')
    if (revision !== undefined && revision !== state.revision) throw new Error('Git changed in another view. Refresh and try again.')
    return state
  }
  const snapshot = (root: string) => {
    const current = lifecycle.snapshot()
    if (current?.rootPath !== root) throw new Error('The active workspace changed')
    return current
  }
  const publish = async (next: GitRepositoryState, revision: number, objects: GitObject[], signal: AbortSignal) => {
    signal.throwIfAborted()
    await store.database.transaction(async (transaction) => {
      const current = await transaction.readGit(next.rootPath)
      if (current?.revision !== revision) throw new Error('Git changed in another tab. Your staged files and commits were preserved.')
      signal.throwIfAborted()
      objects.forEach((object) => transaction.writeGitObject(next.rootPath, object))
      transaction.writeGit(next)
    })
    changed(next.rootPath)
  }
  const mutate = async <T>(task: (signal: AbortSignal) => Promise<T>): Promise<T> => {
    if (operation) throw new Error('Wait for the current Git operation to finish')
    const current = new AbortController(); operation = current
    try { return await task(AbortSignal.any([current.signal, lifetime.signal])) }
    finally { if (operation === current) operation = null }
  }
  const readBlob = async (state: GitRepositoryState, oid: string, signal: AbortSignal) => {
    const stored = await store.database.readGitObject(state.rootPath, oid)
    if (stored) {
      if (stored.type !== 'blob' || (await gitObject('blob', stored.bytes)).oid !== oid) throw new Error('The stored Git blob is damaged')
      return stored
    }
    if (!state.remote) throw new Error('The stored Git blob is missing')
    const bytes = await reader.readBlob(state.remote, oid, FILE_SIZE_LIMIT, signal)
    const object = await gitObject('blob', bytes)
    signal.throwIfAborted()
    await store.database.transaction(async (transaction) => {
      if (await transaction.hasWorkspace(state.rootPath)) transaction.writeGitObject(state.rootPath, object)
    })
    return object
  }
  const pull = createGitPull({ store, lifecycle, client, snapshot, requireState, readBlob, mutate, changed, signal: lifetime.signal })
  const api: WorkspaceGitApi = {
    ...pull.api,
    history: createGitHistory({ store, client, gitlab: reader.gitlab, state: requireState, readBlob, signal: lifetime.signal }),
    onShow: show.subscribe, onChange: change.subscribe, account: account.api,
    author() {
      try {
        const value = JSON.parse(localStorage.getItem(authorKey) ?? 'null')
        if (value && typeof value.name === 'string' && typeof value.email === 'string') return value
      } catch { /* An author can be entered without browser preferences. */ }
      return account.author()
    },
    async status(rootPath): Promise<WorkspaceGitStatus> {
      const state = await readState(rootPath)
      if (!state) return { rootPath, revision: -1, repository: false, branch: null, remote: null, head: null, staged: [], unstaged: [], commits: [] }
      const worktree = await gitWorktree(snapshot(rootPath), state, lifetime.signal)
      return { rootPath, revision: state.revision, repository: true, branch: state.remote?.ref ?? null,
        remote: state.remote?.url ?? null, remoteCapabilities: state.remote?.provider === 'gitlab'
          ? { pull: false, push: false, account: false } : undefined, head: state.head.commit, outgoing: Boolean(state.remote && state.head.commit !== state.remote.commit), staged: gitChanges(state.head.files, state.index),
        unstaged: gitChanges(state.index, worktree.files), commits: state.commits.map(({ oid, message, timestamp }) => ({ oid, message, timestamp })).reverse() }
    },
    initialize(rootPath) { return mutate(async (signal) => {
      snapshot(rootPath)
      if (!await lifecycle.save()) throw new Error('Save the workspace before initializing Git')
      signal.throwIfAborted()
      await store.database.transaction(async (transaction) => {
        if (!await transaction.hasWorkspace(rootPath)) throw new Error('The workspace no longer exists')
        if (!await transaction.readGit(rootPath)) transaction.writeGit(initializeGit(rootPath, null))
      })
      changed(rootPath)
    }) },
    stage({ rootPath, revision, changes }) { return mutate(async (signal) => {
      const state = await requireState(rootPath, revision)
      const worktree = await gitWorktree(snapshot(rootPath), state, signal)
      const next = stageGit(state, worktree.files, changes)
      const objects = changes.flatMap(({ after }) => after ? [worktree.objects.get(after)!] : [])
      await publish(next, revision, objects, signal)
    }) },
    unstage({ rootPath, revision, paths }) { return mutate(async (signal) => {
      const state = await requireState(rootPath, revision)
      await publish(unstageGit(state, paths), revision, [], signal)
    }) },
    commit({ rootPath, revision, message, author }) { return mutate(async (signal) => {
      const state = await requireState(rootPath, revision)
      const result = await commitGit(state, message, author, Math.floor(Date.now() / 1000))
      await publish(result.state, revision, result.objects, signal)
      try { localStorage.setItem(authorKey, JSON.stringify(author)) } catch { /* The commit itself is already durable. */ }
    }) },
    async diff({ rootPath, change, area }) {
      const state = await requireState(rootPath)
      const signal = lifetime.signal
      const worktree = area === 'unstaged' ? await gitWorktree(snapshot(rootPath), state, signal) : null
      if (area === 'unstaged' && (worktree!.files.find((file) => file.path === change.path)?.sha ?? null) !== change.after) {
        throw new Error('This file changed. Select it again to compare the latest version.')
      }
      const side = async (oid: string | null, working: boolean) => {
        if (!oid) return null
        const object = working && worktree?.objects.get(oid) || await readBlob(state, oid, signal)
        return { text: decodeEditableUtf8Text(object.bytes, change.path), size: object.bytes.length }
      }
      const [before, after] = await Promise.all([side(change.before, false), side(change.after, area === 'unstaged')])
      return { path: change.path, before, after }
    },
    push(rootPath) { return mutate(async (signal) => {
      const state = await requireState(rootPath)
      if (!state.remote || !state.head.commit || state.head.commit === state.remote.commit) throw new Error('No local commits are ready to push')
      if (state.remote.provider !== 'github') throw new Error('Publishing local commits to this repository platform is not available yet')
      await pushGitHub(client.http, state, (oid) => readBlob(state, oid, signal), signal)
      // The network write may already have succeeded when cancellation or another tab intervenes.
      // A later push recognizes our commit on the remote and safely retries this acknowledgment.
      signal.throwIfAborted()
      const remote = { ...state.remote, commit: state.head.commit, tree: state.head.tree, files: state.head.files }
      await store.database.transaction(async (transaction) => {
        const current = await transaction.readGit(rootPath)
        const address = await transaction.readAddress(rootPath)
        if (!current || !address) throw new Error('The workspace no longer exists')
        if (current.remote?.commit === remote.commit) return
        const prefixMatches = state.commits.length ? state.commits.every((commit, index) => current.commits[index]?.oid === commit.oid)
          : current.head.commit === state.head.commit || current.commits[0]?.parents.includes(state.head.commit!)
        if (!prefixMatches || current.remote?.commit !== state.remote!.commit) throw new Error('Git changed in another tab; refresh to reconcile the completed push')
        transaction.writeGit({ ...current, revision: current.revision + 1, remote, commits: current.commits.slice(state.commits.length) })
        transaction.writeAddress({ ...address, checkout: remote })
      })
      changed(rootPath)
    }) },
    async branches(rootPath, page) {
      const state = await requireState(rootPath)
      if (!state.remote) throw new Error('This workspace has no remote repository')
      return reader.branches(state.remote, page, lifetime.signal)
    },
    openBranch(rootPath, branch) { return mutate(async (signal) => {
      const state = await requireState(rootPath)
      if (!state.remote || !openBranch) throw new Error('Branch navigation is unavailable')
      snapshot(rootPath)
      if (!await openBranch(state.remote.url, branch, signal, state.remote.provider)) throw new Error('Finish the current input or source draft before changing branches.')
    }) },
    cancel() { operation?.abort(); account.cancel() }
  }
  return { api, reader, show: show.emit, setBranchNavigation(handler: NonNullable<typeof openBranch>) { openBranch = handler },
    dispose() { lifetime.abort(); operation?.abort(); pull.reset(); unsubscribe(); account.dispose(); channel.close(); change.clear(); show.clear() }
  }
}
