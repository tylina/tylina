import { expect, test } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gitObject, type GitFile } from '../../../../packages/repository/src/objects'
import { mergeGitTrees, resolveGitTreeMerge } from '../../../../packages/repository/src/merge'

async function fixture() {
  const blobs = new Map<string, Uint8Array<ArrayBuffer>>()
  const file = async (path: string, text: string | Uint8Array<ArrayBuffer>, mode: GitFile['mode'] = '100644'): Promise<GitFile> => {
    const object = await gitObject('blob', typeof text === 'string' ? new TextEncoder().encode(text) : text)
    blobs.set(object.oid, object.bytes); return { path, sha: object.oid, mode }
  }
  return { file, blobs, read: async (oid: string) => { const bytes = blobs.get(oid); if (!bytes) throw new Error('Missing blob'); return bytes } }
}

test('non-overlapping edits produce the same exact BOM, CRLF and final-newline bytes as git merge-file', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'tylina-git-merge-'))
  try {
    for (const ending of ['\n', '\r\n']) for (const final of ['', ending]) {
      const base = ['\ufeffFirst', 'Second', 'Third', 'Fourth'].join(ending) + final
      const local = base.replace('First', 'Local first'), remote = base.replace('Fourth', 'Remote fourth')
      const { file, read } = await fixture()
      const plan = await mergeGitTrees({ base: [await file('main.typ', base)], local: [await file('main.typ', local)], remote: [await file('main.typ', remote)] }, read, new AbortController().signal)
      expect(plan.conflicts).toEqual([])
      writeFileSync(join(directory, 'base'), base); writeFileSync(join(directory, 'local'), local); writeFileSync(join(directory, 'remote'), remote)
      const expected = execFileSync('git', ['merge-file', '-p', join(directory, 'local'), join(directory, 'base'), join(directory, 'remote')])
      expect(Buffer.from(plan.objects[0].bytes)).toEqual(expected)
    }
  } finally { rmSync(directory, { recursive: true, force: true }) }
})

test('content conflicts preserve both sides without adding conflict markers to any Git object', async () => {
  const { file, read } = await fixture()
  const base = [await file('main.typ', 'Original\n')], local = [await file('main.typ', 'Our writing\n')], remote = [await file('main.typ', 'Their writing\n')]
  const plan = await mergeGitTrees({ base, local, remote }, read, new AbortController().signal)
  expect(plan.files).toEqual([]); expect(plan.objects).toEqual([])
  expect(plan.conflicts).toMatchObject([{ path: 'main.typ', kind: 'content', base, local, remote, suggestion: 'Our writing\n' }])
  await expect(resolveGitTreeMerge(plan, {})).rejects.toThrow('Resolve')
  expect((await resolveGitTreeMerge(plan, { 'main.typ': 'local' })).files).toEqual(local)
  expect((await resolveGitTreeMerge(plan, { 'main.typ': 'remote' })).files).toEqual(remote)
})

test('binary files and delete/modify conflicts retain original bytes and explicit absence', async () => {
  const { file, read } = await fixture()
  const binary = await file('assets/font.ttf', new Uint8Array([0, 1, 2]))
  const base = [binary, await file('chapter.typ', 'Original')]
  const local = [await file(binary.path, new Uint8Array([0, 3])), await file('chapter.typ', 'Edited')]
  const remote = [await file(binary.path, new Uint8Array([0, 4]))]
  const plan = await mergeGitTrees({ base, local, remote }, read, new AbortController().signal)
  expect(plan.conflicts.map(({ kind }) => kind)).toEqual(['binary', 'delete-modify'])
  expect((await resolveGitTreeMerge(plan, { 'assets/font.ttf': 'local', 'chapter.typ': 'remote' })).files).toEqual([local[0]])
})

test('file/directory replacement is one conflict and executable mode merges independently from source', async () => {
  const { file, read } = await fixture()
  const base = [await file('chapter', 'Original'), await file('main.typ', 'Original')]
  const local = [await file('chapter', 'Local edit'), await file('main.typ', 'Original', '100755')]
  const remote = [await file('chapter/main.typ', 'New folder content'), await file('main.typ', 'Remote edit')]
  const plan = await mergeGitTrees({ base, local, remote }, read, new AbortController().signal)
  expect(plan.conflicts).toMatchObject([{ path: 'chapter', kind: 'file-directory', local: [local[0]], remote: [remote[0]] }])
  expect(plan.files).toEqual([{ ...remote[1], mode: '100755' }])
  expect((await resolveGitTreeMerge(plan, { chapter: 'remote' })).files).toEqual([plan.files[0], remote[0]])
  const abort = new AbortController(); abort.abort()
  await expect(mergeGitTrees({ base, local, remote }, read, abort.signal)).rejects.toHaveProperty('name', 'AbortError')
})
