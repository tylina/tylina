import { describe, expect, test } from 'vitest'

import {
  gitCommitBytes,
  gitObject,
  gitTreeObjects,
  type GitFile,
  type GitObject,
  type GitRepositoryState
} from '@tylina/repository'
import { createGitHistory } from '../src/git/history'

describe('browser Git history snapshots', () => {
  test('materializes exact text, binary resources, and modes from immutable objects', async () => {
    const encoder = new TextEncoder()
    const beforeText = await gitObject('blob', encoder.encode('Before\r\n'))
    const afterText = await gitObject('blob', encoder.encode('After\r\n'))
    const binary = await gitObject('blob', new Uint8Array([0, 255, 3]))
    const beforeFiles: GitFile[] = [
      { path: 'main.typ', mode: '100644', sha: beforeText.oid }
    ]
    const afterFiles: GitFile[] = [
      { path: 'main.typ', mode: '100644', sha: afterText.oid },
      { path: 'figure.bin', mode: '100644', sha: binary.oid },
      { path: 'paper.pdf', mode: '100644', sha: afterText.oid },
      { path: 'render.sh', mode: '100755', sha: afterText.oid }
    ]
    const beforeTree = await gitTreeObjects(beforeFiles)
    const afterTree = await gitTreeObjects(afterFiles)
    const author = { name: 'Tylina', email: 'test@example.invalid' }
    const beforeCommit = await gitObject('commit', gitCommitBytes({
      tree: beforeTree.tree,
      parents: [],
      author,
      timestamp: 1,
      message: 'Before'
    }))
    const afterCommit = await gitObject('commit', gitCommitBytes({
      tree: afterTree.tree,
      parents: [beforeCommit.oid],
      author,
      timestamp: 2,
      message: 'After'
    }))
    const objects = new Map<string, GitObject>([
      beforeText,
      afterText,
      binary,
      ...beforeTree.objects,
      ...afterTree.objects,
      beforeCommit,
      afterCommit
    ].map((object) => [object.oid, object]))
    const rootPath = '/workspaces/paper'
    const state: GitRepositoryState = {
      rootPath,
      revision: 1,
      remote: null,
      head: { commit: afterCommit.oid, tree: afterTree.tree, files: afterFiles },
      index: afterFiles,
      commits: []
    }
    const store = {
      database: {
        readGitObject: async (_rootPath: string, oid: string) => objects.get(oid) ?? null,
        transaction: async (run: (transaction: {
          hasWorkspace(rootPath: string): Promise<boolean>
          writeGitObject(rootPath: string, object: GitObject): void
        }) => Promise<void>) => run({
          hasWorkspace: async () => true,
          writeGitObject: () => undefined
        })
      }
    }
    const lifetime = new AbortController()
    const history = createGitHistory({
      store: store as never,
      client: {} as never,
      gitlab: {} as never,
      state: async () => state,
      readBlob: async (_state, oid) => {
        const object = objects.get(oid)
        if (!object || object.type !== 'blob') throw new Error('missing blob')
        return object
      },
      signal: lifetime.signal
    })

    const comparison = await history.snapshot({ rootPath, oid: afterCommit.oid })
    const pathComparison = await history.pathDiff({
      rootPath,
      oid: afterCommit.oid,
      path: 'main.typ'
    })

    expect(comparison.before.oid).toBe(beforeCommit.oid)
    expect(comparison.before.entries).toEqual([{
      path: 'main.typ', mode: 0o644, size: 8, text: 'Before\r\n'
    }])
    expect(comparison.after.entries).toEqual([
      { path: 'figure.bin', mode: 0o644, size: 3, contentsBase64: 'AP8D' },
      { path: 'main.typ', mode: 0o644, size: 7, text: 'After\r\n' },
      { path: 'paper.pdf', mode: 0o644, size: 7, contentsBase64: 'QWZ0ZXINCg==' },
      { path: 'render.sh', mode: 0o755, size: 7, text: 'After\r\n' }
    ])
    expect(pathComparison).toEqual({
      path: 'main.typ',
      before: { size: 8, text: 'Before\r\n' },
      after: { size: 7, text: 'After\r\n' }
    })
    await expect(history.pathDiff({
      rootPath,
      oid: afterCommit.oid,
      path: 'paper.pdf'
    })).resolves.toEqual({
      path: 'paper.pdf',
      before: null,
      after: { size: 7, text: null }
    })
    await expect(history.pathDiff({
      rootPath,
      oid: afterCommit.oid,
      path: 'unchanged.typ'
    })).resolves.toBeNull()
  })
})
