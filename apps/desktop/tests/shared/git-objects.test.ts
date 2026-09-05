import { expect, test } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gitObject, gitTreeObjects, gitCommitBytes } from '../../../../packages/repository/src/objects'

test('portable trees and commits are actual Git objects, including byte-sorted Unicode and executable files', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'tylina-git-objects-'))
  const git = (args: string[], input?: Uint8Array | string) => execFileSync('git', ['-C', directory, ...args], { input }).toString().trim()
  try {
    git(['init', '-q'])
    const bytes = new TextEncoder().encode('\ufeff中文\r\n')
    const blob = await gitObject('blob', bytes)
    expect(git(['hash-object', '-w', '--stdin'], bytes)).toBe(blob.oid)
    const files = ['a/file.typ', 'a.typ', '😀.typ', '\ue000.typ', '中文/章节 %.typ'].map((path) => ({ path, sha: blob.oid, mode: '100755' as const }))
    const result = await gitTreeObjects(files)
    for (const object of result.objects) expect(git(['hash-object', '-w', '-t', object.type, '--stdin'], object.bytes)).toBe(object.oid)
    const listing = git(['ls-tree', '-r', '-z', result.tree]).split('\0').slice(0, -1).map((record) => record.split('\t').at(-1)).sort()
    expect(listing).toEqual(files.map((file) => file.path).sort())
    const commit = await gitObject('commit', gitCommitBytes({ tree: result.tree, parents: [], author: { name: '作者', email: 'author@example.com' }, timestamp: 1788624000, message: 'First commit\n\nComplete bytes.' }))
    expect(git(['hash-object', '-w', '-t', 'commit', '--stdin'], commit.bytes)).toBe(commit.oid)
    git(['update-ref', 'refs/heads/test', commit.oid])
    expect(git(['fsck', '--strict', '--no-reflogs'])).toBe('')
    const canonicalTree = git(['mktree', '-z'], result.objects.find((object) => object.oid === result.tree) ?
      execFileSync('git', ['-C', directory, 'ls-tree', '-z', result.tree]) : '')
    expect(canonicalTree).toBe(result.tree)
  } finally { rmSync(directory, { recursive: true, force: true }) }
})

test('empty trees use the standard Git identity and path conflicts fail before committing', async () => {
  expect((await gitTreeObjects([])).tree).toBe('4b825dc642cb6eb9a060e54bf8d69288fbee4904')
  const sha = 'a'.repeat(40)
  await expect(gitTreeObjects([{ path: 'a', sha, mode: '100644' }, { path: 'a/main.typ', sha, mode: '100644' }])).rejects.toThrow('conflicts')
  expect(() => gitCommitBytes({ tree: sha, parents: [], author: { name: 'Fake\nauthor', email: 'user@example.com' }, timestamp: 1, message: 'Message' })).toThrow()
})
