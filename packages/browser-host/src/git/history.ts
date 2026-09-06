import type { WorkspaceGitCommitSummary, WorkspaceGitHistoryApi } from '@tylina/editor-host/workspace-git'
import { decodeEditableUtf8Text } from '@tylina/editor-host/workspace-text-content'
import { gitObject, readGitCommit, readGitTree, githubHistory, githubReadCommit, githubReadTree, gitChanges, gitlabHistory, gitlabReadCommit,
  requireObjectId, type GitFile, type GitHistoryCommit, type GitObject, type GitRepositoryState, type GitHubRepositoryClient, type GitLabRepositoryClient } from '@tylina/repository'
import type { BrowserWorkspaceStore } from '../workspace/store'

export function createGitHistory(options: {
  store: BrowserWorkspaceStore
  client: GitHubRepositoryClient
  gitlab: GitLabRepositoryClient
  state(rootPath: string): Promise<GitRepositoryState>
  readBlob(state: GitRepositoryState, oid: string, signal: AbortSignal): Promise<GitObject>
  signal: AbortSignal
}): WorkspaceGitHistoryApi {
  const { store, client } = options
  const commitCache = new Map<string, GitHistoryCommit>()
  const scope = (signal?: AbortSignal) => signal ? AbortSignal.any([signal, options.signal]) : options.signal
  const cached = (root: string, commit: GitHistoryCommit) => {
    const key = `${root}\0${commit.oid}`
    commitCache.delete(key); commitCache.set(key, commit)
    if (commitCache.size > 300) commitCache.delete(commitCache.keys().next().value!)
    return commit
  }
  const project = <T extends Omit<GitHistoryCommit, 'tree'>>(state: GitRepositoryState, commit: T): T & { unpublished: boolean } => ({ ...commit,
    unpublished: state.commits.some((entry) => entry.oid === commit.oid) })
  const localObject = async (state: GitRepositoryState, oid: string, type: 'commit' | 'tree') => {
    requireObjectId(oid)
    const object = await store.database.readGitObject(state.rootPath, oid)
    if (object && (object.type !== type || (await gitObject(type, object.bytes)).oid !== oid)) throw new Error('The stored Git history object is damaged')
    return object
  }
  const readCommit = async (state: GitRepositoryState, oid: string, signal: AbortSignal) => {
    signal.throwIfAborted()
    const cachedCommit = commitCache.get(`${state.rootPath}\0${oid}`)
    if (cachedCommit) return cachedCommit
    const object = await localObject(state, oid, 'commit')
    if (object) return cached(state.rootPath, { ...readGitCommit(object.bytes), oid })
    if (!state.remote) throw new Error('The stored Git commit is missing')
    if (state.remote.provider === 'github') return cached(state.rootPath, await githubReadCommit(client, state.remote.url, oid, signal))
    const result = await gitlabReadCommit(options.gitlab, state.remote.url, oid, signal)
    signal.throwIfAborted()
    await store.database.transaction(async (transaction) => {
      if (await transaction.hasWorkspace(state.rootPath)) result.objects.forEach((object) => transaction.writeGitObject(state.rootPath, object))
    })
    return cached(state.rootPath, result.commit)
  }
  const readFiles = async (state: GitRepositoryState, oid: string, signal: AbortSignal): Promise<GitFile[]> => {
    const files: GitFile[] = []
    const visit = async (tree: string, prefix: string, depth: number): Promise<void> => {
      signal.throwIfAborted()
      if (depth > 64 || files.length > 16_384) throw new Error('The Git tree exceeds the comparison limit')
      const object = await localObject(state, tree, 'tree')
      if (!object) {
        if (!state.remote) throw new Error('The stored Git tree is missing')
        if (state.remote.provider !== 'github') throw new Error('The selected Git tree is no longer available. Select the commit again.')
        const remote = await githubReadTree(client, state.remote.url, tree, signal)
        signal.throwIfAborted()
        await store.database.transaction(async (transaction) => {
          if (await transaction.hasWorkspace(state.rootPath)) remote.objects.forEach((object) => transaction.writeGitObject(state.rootPath, object))
        })
        files.push(...remote.files.map((file) => ({ ...file, path: prefix + file.path })))
        return
      }
      for (const entry of readGitTree(object.bytes)) {
        if (entry.mode === '40000') await visit(entry.oid, prefix + entry.name + '/', depth + 1)
        else files.push({ path: prefix + entry.name, sha: entry.oid, mode: entry.mode })
      }
    }
    await visit(oid, '', 0)
    if (files.length > 16_384) throw new Error('The Git tree exceeds the comparison limit')
    return files
  }
  const api: WorkspaceGitHistoryApi = {
    async list({ rootPath, cursor }, inputSignal) {
      const signal = scope(inputSignal), state = await options.state(rootPath)
      let next = cursor?.commit ?? state.head.commit
      if (!next) return { commits: [], nextCursor: null }
      requireObjectId(next)
      const commits: WorkspaceGitCommitSummary[] = []
      if (!cursor?.page) {
        const seen = new Set<string>()
        while (next && commits.length < 30) {
          signal.throwIfAborted()
          if (seen.has(next)) throw new Error('The Git history contains a cycle')
          seen.add(next)
          const object = await localObject(state, next, 'commit')
          if (!object) break
          const commit = cached(rootPath, { ...readGitCommit(object.bytes), oid: next })
          commits.push(project(state, commit)); next = commit.parents[0] ?? null
        }
        if (commits.length || !next) return { commits, nextCursor: next ? { commit: next } : null }
      }
      if (!state.remote) throw new Error('The stored Git history is incomplete')
      const page = cursor?.page ?? 1, anchor = next!
      if (state.remote.provider === 'gitlab') {
        const result = await gitlabHistory(options.gitlab, state.remote.url, anchor, page, signal)
        return { commits: result.commits.map((commit) => project(state, commit)),
          nextCursor: result.more ? { commit: anchor, page: page + 1 } : null }
      }
      const result = await githubHistory(client, state.remote.url, anchor, page, signal)
      return { commits: result.commits.map((commit) => project(state, cached(rootPath, commit))),
        nextCursor: result.more ? { commit: anchor, page: page + 1 } : null }
    },
    async read({ rootPath, oid, parent = 0 }, inputSignal) {
      const signal = scope(inputSignal), state = await options.state(rootPath)
      const commit = await readCommit(state, oid, signal)
      if (!Number.isSafeInteger(parent) || parent < 0 || parent >= Math.max(1, commit.parents.length)) throw new Error('Choose a valid commit parent')
      const parentId = commit.parents[parent] ?? null
      const before = parentId ? await readCommit(state, parentId, signal) : null
      const [previous, current] = await Promise.all([
        before ? readFiles(state, before.tree, signal) : Promise.resolve([]), readFiles(state, commit.tree, signal)
      ])
      signal.throwIfAborted()
      return { commit: project(state, commit), parent: parentId, changes: gitChanges(previous, current) }
    },
    async diff(request, inputSignal) {
      const signal = scope(inputSignal), detail = await api.read(request, signal), state = await options.state(request.rootPath)
      const change = detail.changes.find((change) => change.path === request.path)
      if (!change) throw new Error('This file is not part of the selected commit comparison')
      const side = async (oid: string | null) => {
        if (!oid) return null
        const { bytes } = await options.readBlob(state, oid, signal)
        return { size: bytes.length, text: bytes.length <= 2 * 1024 * 1024 ? decodeEditableUtf8Text(bytes) : null }
      }
      const [before, after] = await Promise.all([side(change.before), side(change.after)])
      return { path: request.path, before, after }
    }
  }
  return api
}
