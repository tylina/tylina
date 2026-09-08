import { afterEach, expect, test } from 'vitest'
import { mkdtemp, mkdir, realpath, rm, symlink, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readWorkspaceFileContent, readWorkspaceDirectoryEntries } from '../../../src/main/workspace-persistence/file-reader'

const roots: string[] = []
afterEach(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))) })
async function setup() {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tylina-file-read-'))); roots.push(root)
  const drafts = join(root, 'drafts'); await mkdir(drafts)
  return { root, drafts }
}

test('reads exact binary and text bytes without enrolling sibling files', async () => {
  const { root, drafts } = await setup()
  const original = Buffer.from('\ufeffLine\r\n第二行\rThird\n')
  const path = join(root, 'text.typ'); await writeFile(path, original)
  // An unrelated symlink/special directory must not be traversed during a single-file read.
  await mkdir(join(root, '.git')); await symlink('/not-a-real-workspace', join(root, 'unused'))
  const text = await readWorkspaceFileContent({ rootPath: root, path }, drafts)
  expect(Buffer.from(text!.bytes)).toEqual(original)
  expect(text!.version).toBeTruthy()
  const bytes = Buffer.from([0, 255, 0, 2])
  await writeFile(join(root, 'image.png'), bytes)
  expect(Buffer.from((await readWorkspaceFileContent({ rootPath: root, path: join(root, 'image.png') }, drafts))!.bytes)).toEqual(bytes)
  expect(await readWorkspaceFileContent({ rootPath: root, path: join(root, 'absent.typ') }, drafts)).toBeNull()
})

test('maps virtual drafts and selected root aliases without exposing physical paths in results', async () => {
  const { root, drafts } = await setup()
  const draftRoot = '/drafts/20260802-120000'
  await mkdir(join(drafts, '20260802-120000'))
  await writeFile(join(drafts, '20260802-120000', 'main.typ'), 'Draft')
  const result = await readWorkspaceFileContent({ rootPath: draftRoot, path: `${draftRoot}/main.typ` }, drafts)
  expect(new TextDecoder().decode(result!.bytes)).toBe('Draft')
  expect(Object.keys(result!).sort()).toEqual(['bytes', 'mode', 'version'])
  const alias = join(root, 'alias'); await symlink(join(drafts, '20260802-120000'), alias)
  expect(new TextDecoder().decode((await readWorkspaceFileContent({ rootPath: alias, path: join(alias, 'main.typ') }, drafts))!.bytes)).toBe('Draft')
})

test('rejects escaping, metadata, symlink and oversized reads through the shared filesystem policy', async () => {
  const { root, drafts } = await setup()
  await expect(readWorkspaceFileContent({ rootPath: root, path: '/outside.typ' }, drafts)).rejects.toThrow()
  await mkdir(join(root, '.git')); await writeFile(join(root, '.git', 'config'), 'private metadata')
  await expect(readWorkspaceFileContent({ rootPath: root, path: join(root, '.git', 'config') }, drafts)).rejects.toThrow()
  await writeFile(join(root, 'target.typ'), 'Target'); await symlink(join(root, 'target.typ'), join(root, 'link.typ'))
  await expect(readWorkspaceFileContent({ rootPath: root, path: join(root, 'link.typ') }, drafts)).rejects.toThrow()
  const huge = join(root, 'huge.bin'); await writeFile(huge, ''); await truncate(huge, 65 * 1024 * 1024)
  await expect(readWorkspaceFileContent({ rootPath: root, path: huge }, drafts)).rejects.toThrow()
})

test('discovers only direct metadata and skips repository internals and unsupported symlinks', async () => {
  const { root, drafts } = await setup()
  await mkdir(join(root, 'chapters')); await writeFile(join(root, 'chapters', 'child.typ'), 'Not loaded')
  await mkdir(join(root, '.git')); await writeFile(join(root, '.git', 'config'), 'Never listed')
  await symlink(join(root, 'chapters'), join(root, 'linked-chapters'))
  const entries = await readWorkspaceDirectoryEntries({ rootPath: root, path: root }, drafts)
  expect(entries.map(({ name }) => name).sort()).toEqual(['chapters', 'drafts'])
  expect(entries.every((entry) => entry.kind === 'directory' && !('bytes' in entry))).toBe(true)
  const children = await readWorkspaceDirectoryEntries({ rootPath: root, path: join(root, 'chapters') }, drafts)
  expect(children).toHaveLength(1); expect(children[0]).toMatchObject({ name: 'child.typ', kind: 'file', size: 10 })
  await expect(readWorkspaceDirectoryEntries({ rootPath: root, path: join(root, '.git') }, drafts)).rejects.toThrow()
})
