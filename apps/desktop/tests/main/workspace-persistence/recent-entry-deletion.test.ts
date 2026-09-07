import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, test, vi } from 'vitest'
import { createWorkspacePersistenceService } from '../../../src/main/workspace-persistence/service'

test('explicit group deletion trashes registered native content, while ordinary removal preserves it', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tylina-group-delete-'))
  const rootPath = join(dir, 'paper.typ'), recentFilePath = join(dir, 'recent.json')
  const entry = { kind: 'file' as const, rootPath, mainFilePath: rootPath, label: 'Paper', updatedAt: 1 }
  const trashPath = vi.fn(async (path: string) => { await rename(path, join(dir, 'trashed.typ')) })
  const service = createWorkspacePersistenceService({ settingsFilePath: join(dir, 'settings.json'), recentFilePath,
    draftsDirPath: join(dir, 'drafts'), trashPath })
  try {
    await writeFile(rootPath, 'Canonical source')
    await writeFile(recentFilePath, JSON.stringify({ version: 2, recentEntries: [entry] }))
    await service.deleteRecentEntry(entry)
    expect(await readFile(rootPath, 'utf8')).toBe('Canonical source')
    expect(trashPath).not.toHaveBeenCalled()
    trashPath.mockRejectedValueOnce(new Error('Trash is unavailable'))
    await expect(service.deleteRecentEntry(entry, { deleteContents: true })).rejects.toThrow('Trash is unavailable')
    expect(await readFile(rootPath, 'utf8')).toBe('Canonical source')
    await service.deleteRecentEntry(entry, { deleteContents: true })
    expect(await readFile(join(dir, 'trashed.typ'), 'utf8')).toBe('Canonical source')
    await expect(readFile(rootPath)).rejects.toMatchObject({ code: 'ENOENT' })
    await expect(service.deleteRecentEntry({ ...entry, rootPath: join(dir, 'unlisted.typ') }, { deleteContents: true }))
      .rejects.toThrow('no longer in the library')
  } finally { service.dispose(); await rm(dir, { recursive: true, force: true }) }
})

test('group deletion moves a complete draft directory and its resources to Trash', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tylina-group-draft-')), draftsDirPath = join(dir, 'drafts')
  const draftPath = join(draftsDirPath, 'group-draft')
  const cleanup = vi.fn(async () => undefined)
  const service = createWorkspacePersistenceService({ settingsFilePath: join(dir, 'settings.json'),
    recentFilePath: join(dir, 'recent.json'), draftsDirPath, deleteAppWorkspaceData: cleanup,
    trashPath: (path) => rename(path, join(dir, 'trashed-draft')) })
  try {
    await mkdir(draftPath, { recursive: true })
    await writeFile(join(draftPath, 'main.typ'), 'Draft source')
    await writeFile(join(draftPath, 'asset.bin'), new Uint8Array([0, 255, 42]))
    await service.deleteRecentEntry({ kind: 'untitled', rootPath: '/drafts/group-draft',
      mainFilePath: '/drafts/group-draft/main.typ', label: 'Draft', updatedAt: 1 }, { deleteContents: true })
    expect(await readFile(join(dir, 'trashed-draft/main.typ'), 'utf8')).toBe('Draft source')
    expect([...await readFile(join(dir, 'trashed-draft/asset.bin'))]).toEqual([0, 255, 42])
    expect(cleanup).toHaveBeenCalledWith('/drafts/group-draft')
  } finally { service.dispose(); await rm(dir, { recursive: true, force: true }) }
})
