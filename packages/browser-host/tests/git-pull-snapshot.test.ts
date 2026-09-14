import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import {
  gitObject,
  gitTreeObjects,
  type GitFile,
  type GitObject,
  type GitRepositoryState
} from '@tylina/repository'
import { describe, expect, test, vi } from 'vitest'
import { createGitPull } from '../src/git/pull'

describe('browser Git pull snapshots', () => {
  test('identifies the preview by its exact result tree instead of the remote commit', async () => {
    const rootPath = '/workspaces/paper'
    const repositoryUrl = 'https://github.com/example/paper'
    const localBlob = await gitObject('blob', new TextEncoder().encode('Local\n'))
    const remoteBlob = await gitObject('blob', new TextEncoder().encode('Remote\n'))
    const localFiles: GitFile[] = [
      { path: 'main.typ', sha: localBlob.oid, mode: '100644' }
    ]
    const remoteFiles: GitFile[] = [
      { path: 'main.typ', sha: remoteBlob.oid, mode: '100644' }
    ]
    const localTree = await gitTreeObjects(localFiles)
    const remoteTree = await gitTreeObjects(remoteFiles)
    const localCommit = '1'.repeat(40)
    const previousRemoteCommit = '2'.repeat(40)
    const incomingCommit = '3'.repeat(40)
    const remote = {
      provider: 'github' as const,
      url: repositoryUrl,
      ref: 'main',
      commit: previousRemoteCommit,
      tree: localTree.tree,
      files: localFiles
    }
    const incoming = {
      ...remote,
      commit: incomingCommit,
      tree: remoteTree.tree,
      files: remoteFiles
    }
    const state: GitRepositoryState = {
      rootPath,
      revision: 4,
      remote,
      head: { commit: localCommit, tree: localTree.tree, files: localFiles },
      index: localFiles,
      commits: []
    }
    const workspace: PersistedWorkspaceRecord = {
      rootPath,
      mainFilePath: `${rootPath}/main.typ`,
      activeSourceFilePath: `${rootPath}/main.typ`,
      filePaths: [`${rootPath}/main.typ`],
      files: {
        [`${rootPath}/main.typ`]: {
          path: `${rootPath}/main.typ`,
          contents: 'Local\n'
        }
      },
      resources: {}
    }
    const objects = new Map<string, GitObject>([
      [localBlob.oid, localBlob],
      [remoteBlob.oid, remoteBlob]
    ])
    const signal = new AbortController().signal
    const client = {
      resolve: vi.fn(async () => ({
        location: { owner: 'example', name: 'paper', url: repositoryUrl },
        ref: 'main',
        commit: incomingCommit,
        tree: remoteTree.tree
      })),
      checkout: vi.fn(async () => ({
        checkout: incoming,
        files: [{ path: 'main.typ', bytes: remoteBlob.bytes }]
      })),
      http: {
        json: vi.fn(async () => ({
          status: 'ahead',
          merge_base_commit: { sha: localCommit }
        }))
      }
    }
    const { api } = createGitPull({
      store: {} as never,
      lifecycle: { canChangeWorkspace: () => true } as never,
      client: client as never,
      snapshot: () => workspace,
      requireState: async () => state,
      readBlob: async (_state, oid) => {
        const object = objects.get(oid)
        if (!object) throw new Error('Missing test blob')
        return object
      },
      mutate: async (task) => task(signal),
      changed: () => undefined,
      signal
    })

    const preview = await api.preparePull!(rootPath)
    expect(preview).not.toBeNull()
    const snapshot = await api.pullSnapshot!({
      id: preview!.id,
      rootPath
    })

    expect(snapshot.comparison.before.oid).toBe(localCommit)
    expect(snapshot.comparison.after.oid).toBe(remoteTree.tree)
    expect(snapshot.comparison.after.oid).not.toBe(incomingCommit)
    expect(snapshot.comparison.after.entries).toEqual([
      { path: 'main.typ', mode: 0o644, size: 7, text: 'Remote\n' }
    ])
  })
})
