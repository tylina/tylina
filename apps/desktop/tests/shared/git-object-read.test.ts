import { expect, test } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { gitObject, gitCommitBytes, gitTreeObjects } from '../../../../packages/repository/src/objects'
import { readGitCommit, readGitTree } from '../../../../packages/repository/src/object-read'

test('history reads the same author, parents, full message and binary trees as real Git', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'tylina-git-history-'))
  const git = (args: string[], input?: Uint8Array | string) => execFileSync('git', ['-C', directory, ...args], { input })
  try {
    git(['init', '-q'])
    const blob = await gitObject('blob', new TextEncoder().encode('Original\r\n中文'))
    const trees = await gitTreeObjects([{ path: '章节/one.typ', sha: blob.oid, mode: '100755' }, { path: 'main.typ', sha: blob.oid, mode: '100644' }])
    for (const object of [blob, ...trees.objects]) git(['hash-object', '-w', '-t', object.type, '--stdin'], object.bytes)
    const original = { tree: trees.tree, parents: [], author: { name: '作者', email: 'writer@example.com' }, timestamp: 1788624000,
      message: 'A named version\n\nA complete message.\n' }
    const object = await gitObject('commit', gitCommitBytes(original))
    git(['hash-object', '-w', '-t', 'commit', '--stdin'], object.bytes)
    const parsed = readGitCommit(git(['cat-file', 'commit', object.oid]))
    expect(parsed).toEqual(original)
    const root = readGitTree(git(['cat-file', 'tree', trees.tree]))
    expect(root.map(({ name }) => name)).toEqual(['main.typ', '章节'])
    expect(readGitTree(git(['cat-file', 'tree', root[1].oid]))).toEqual([{ name: 'one.typ', mode: '100755', oid: blob.oid }])
    const headers = new TextDecoder().decode(object.bytes).replace('\n\n', '\ngpgsig -----BEGIN SIGNATURE-----\n continued\n -----END SIGNATURE-----\n\n')
    expect(readGitCommit(new TextEncoder().encode(headers))).toEqual(original)
    expect(() => readGitTree(new Uint8Array([49, 32, 120, 0]))).toThrow('truncated')
    expect(() => readGitCommit(new TextEncoder().encode('tree invalid\n\nmessage'))).toThrow()
  } finally { rmSync(directory, { recursive: true, force: true }) }
})
