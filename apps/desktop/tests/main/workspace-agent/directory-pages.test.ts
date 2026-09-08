import { mkdtemp, mkdir, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import { createNodeWorkspaceFileSystem, createNodeWorkspaceFileCommands } from '@tylina/node-runtime/workspace'
import { createWorkspaceFileToolRegistry } from '@tylina/agent-tools/files'

const roots: string[] = []
async function project() {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tylina-directory-pages-')))
  roots.push(root)
  return root
}
afterEach(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))) })

test('lists a directory larger than the old workspace cap in bounded metadata pages', async () => {
  const root = await project()
  await mkdir(join(root, '.git'))
  await writeFile(join(root, '.git/config'), 'must not list')
  await symlink('.git', join(root, 'alias'))
  for (let offset = 0; offset < 4200; offset += 100) {
    await Promise.all(Array.from({ length: 100 }, (_, i) => writeFile(join(root, `file-${offset + i}.txt`), '')))
  }
  const owner = createNodeWorkspaceFileCommands(root)
  const tools = createWorkspaceFileToolRegistry(owner)
  try {
    const names = new Set<string>()
    let cursor: string | undefined
    do {
      const result = await tools.call('tylina_list_files', { directory: '', limit: 128, ...(cursor ? { cursor } : {}) })
      expect(result.isError).not.toBe(true)
      const page = result.structuredContent as { files: { file: string; kind: string }[]; nextCursor: string | null; total: null }
      expect(page.files.length).toBeLessThanOrEqual(128)
      expect(page.total).toBeNull()
      for (const file of page.files) {
        expect(file.kind).toBe('unloaded')
        expect(names.has(file.file)).toBe(false)
        names.add(file.file)
      }
      cursor = page.nextCursor ?? undefined
    } while (cursor)
    expect(names.size).toBe(4200)
    expect(names.has('alias')).toBe(false)
    expect(names.has('.git')).toBe(false)
  } finally { await owner.close() }
})

test('continuations survive a new filesystem instance but reject changed directories and other scopes', async () => {
  const root = await project()
  await Promise.all(['a', 'b', 'c'].map((name) => writeFile(join(root, name), '')))
  await mkdir(join(root, 'nested'))
  const first = await createNodeWorkspaceFileSystem(root).readDirectoryPage!('', { limit: 1 })
  expect(first.nextCursor).toBeTypeOf('string')
  const fs = createNodeWorkspaceFileSystem(root), request = { limit: 1, cursor: first.nextCursor! }
  expect((await fs.readDirectoryPage!('', request)).entries).toHaveLength(1)
  await expect(fs.readDirectoryPage!('nested', request)).rejects.toThrow('changed')
  await expect(createNodeWorkspaceFileSystem(await project()).readDirectoryPage!('', request)).rejects.toThrow('changed')
  await writeFile(join(root, 'new'), '')
  await expect(fs.readDirectoryPage!('', request)).rejects.toThrow('changed')
  expect((await fs.readDirectoryPage!('', { limit: 10 })).entries).toHaveLength(5)
})

test('validates page requests and aborts before opening a directory', async () => {
  const fs = createNodeWorkspaceFileSystem(await project())
  const controller = new AbortController(); controller.abort()
  await expect(fs.readDirectoryPage!('', { limit: 1 }, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
  for (const limit of [0, -1, 257, 1.5]) await expect(fs.readDirectoryPage!('', { limit })).rejects.toThrow('limit')
  await expect(fs.readDirectoryPage!('', { limit: 1, cursor: 'invalid' })).rejects.toThrow('cursor')
  await expect(fs.readDirectoryPage!('../outside', { limit: 1 })).rejects.toThrow('canonical')
})

test('only stats the requested page and discards enumeration interrupted by cancellation or storage changes', async () => {
  const root = await project()
  await Promise.all(Array.from({ length: 30 }, (_, i) => writeFile(join(root, `entry-${i}`), 'unchanged')))
  const fs = createNodeWorkspaceFileSystem(root)
  const original = fs.stat.bind(fs)
  const stats = vi.spyOn(fs, 'stat')
  const first = await fs.readDirectoryPage!('', { limit: 5 })
  expect(stats).toHaveBeenCalledTimes(5)
  stats.mockClear()
  await fs.readDirectoryPage!('', { limit: 5, cursor: first.nextCursor! })
  expect(stats).toHaveBeenCalledTimes(5)
  const controller = new AbortController()
  stats.mockImplementationOnce(async (path, signal) => {
    const result = await original(path, signal)
    controller.abort()
    return result
  })
  await expect(fs.readDirectoryPage!('', { limit: 5 }, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
  stats.mockImplementationOnce(async (path, signal) => {
    const result = await original(path, signal)
    await writeFile(join(root, 'new-entry'), '')
    return result
  })
  await expect(fs.readDirectoryPage!('', { limit: 5 })).rejects.toThrow('changed')
  expect((await fs.readDirectoryPage!('', { limit: 5 })).entries).toHaveLength(5)
})
