import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, test, vi } from 'vitest'
import * as atomic from '@tylina/node-runtime/atomic-file'
import type { PersistedWorkspaceRecord, WorkspaceSessionSaveRequest } from '@tylina/editor-host/workspace-persistence'
import { createWorkspacePersistenceService } from '../../../src/main/workspace-persistence/service'

const rootPath = '/drafts/resource-lifecycle', main = `${rootPath}/main.typ`, image = `${rootPath}/image.png`
function request(workspace: PersistedWorkspaceRecord, baseline?: PersistedWorkspaceRecord): WorkspaceSessionSaveRequest {
  const entry = { kind: 'untitled' as const, rootPath, mainFilePath: workspace.mainFilePath, label: 'Images', updatedAt: 1 }
  return { version: 2, updatedAt: 1, sidebarCollapsed: false, mode: 'split', recentEntries: [entry],
    currentWorkspace: { workspaceRootPath: rootPath, activeSourceFilePath: workspace.activeSourceFilePath, entry },
    draftWorkspace: workspace, ...(baseline ? { draftBaseline: baseline } : {}) }
}

for (const contentsBase64 of ['AP+A', '']) {
  test(`resource-only Draft saves and restores exact bytes without a main (${contentsBase64 ? 'binary' : 'empty'})`, async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-draft-resources-'))
    const options = { settingsFilePath: join(dir, 'settings.json'), recentFilePath: join(dir, 'recent.json'),
      draftsDirPath: join(dir, 'drafts') }
    let service = createWorkspacePersistenceService(options)
    const workspace: PersistedWorkspaceRecord = { rootPath, mainFilePath: null, activeSourceFilePath: null,
      files: {}, resources: { [image]: { path: image, kind: 'image', contentsBase64 } }, filePaths: [image] }
    try {
      expect(await service.saveSession(request(workspace))).toMatchObject({ status: 'saved' })
      expect(await readFile(join(dir, 'drafts/resource-lifecycle/image.png'))).toEqual(Buffer.from(contentsBase64, 'base64'))
      service.dispose(); service = createWorkspacePersistenceService(options)
      const restored = (await service.loadSession())?.workspaces.find(item => item.rootPath === rootPath)
      expect(restored).toMatchObject({ mainFilePath: null, activeSourceFilePath: null, files: {}, resources: workspace.resources })
      const removed = { ...workspace, resources: {}, filePaths: [] }
      expect(await service.saveSession(request(removed, restored))).toMatchObject({ status: 'saved' })
      await expect(readFile(join(dir, 'drafts/resource-lifecycle/image.png'))).rejects.toMatchObject({ code: 'ENOENT' })
      expect(await service.saveSession(request(workspace, removed))).toMatchObject({ status: 'saved' })
      expect(await readFile(join(dir, 'drafts/resource-lifecycle/image.png'))).toEqual(Buffer.from(contentsBase64, 'base64'))
    } finally { service.dispose(); await rm(dir, { recursive: true, force: true }) }
  })
}

test('deleting a Draft main persists its absence and keeps a secondary Source file after restart', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tylina-draft-main-delete-'))
  const options = { settingsFilePath: join(dir, 'settings.json'), recentFilePath: join(dir, 'recent.json'), draftsDirPath: join(dir, 'drafts') }
  let service = createWorkspacePersistenceService(options)
  const notes = `${rootPath}/notes.txt`
  const before: PersistedWorkspaceRecord = { rootPath, mainFilePath: main, activeSourceFilePath: main,
    files: { [main]: { path: main, contents: '= Main' }, [notes]: { path: notes, contents: 'Keep these notes' } }, resources: {} }
  const after: PersistedWorkspaceRecord = { ...before, mainFilePath: null, activeSourceFilePath: notes,
    files: { [notes]: before.files[notes] }, filePaths: [notes] }
  try {
    expect(await service.saveSession(request(before))).toMatchObject({ status: 'saved' })
    expect(await service.saveSession(request(after, before))).toMatchObject({ status: 'saved' })
    await expect(readFile(join(dir, 'drafts/resource-lifecycle/main.typ'))).rejects.toMatchObject({ code: 'ENOENT' })
    service.dispose(); service = createWorkspacePersistenceService(options)
    const restored = (await service.loadSession())?.workspaces.find(item => item.rootPath === rootPath)
    expect(restored).toMatchObject({ mainFilePath: null, activeSourceFilePath: notes, files: after.files })
    expect(restored?.files[main]).toBeUndefined()
    expect(await service.saveSession(request(before, restored))).toMatchObject({ status: 'saved' })
    expect(await readFile(join(dir, 'drafts/resource-lifecycle/main.typ'), 'utf8')).toBe('= Main')
  } finally { service.dispose(); await rm(dir, { recursive: true, force: true }) }
})


test('a failed Draft batch can be reopened unchanged and the original edit can be retried', async () => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'tylina-draft-batch-restart-')))
  const options = { settingsFilePath: join(dir, 'settings.json'), recentFilePath: join(dir, 'recent.json'), draftsDirPath: join(dir, 'drafts') }
  let service = createWorkspacePersistenceService(options)
  const nextMain = `${rootPath}/a-new.typ`
  const before: PersistedWorkspaceRecord = { rootPath, mainFilePath: main, activeSourceFilePath: main,
    files: { [main]: { path: main, contents: '= Original' } }, resources: { [image]: { path: image, kind: 'image', contentsBase64: 'AP+A' } } }
  const after: PersistedWorkspaceRecord = { ...before, mainFilePath: nextMain, activeSourceFilePath: nextMain,
    files: { [nextMain]: { path: nextMain, contents: '= Changed' } }, resources: {} }
  try {
    expect(await service.saveSession(request(before))).toMatchObject({ status: 'saved' })
    const write = atomic.writeAtomicBufferFile
    const failed = vi.spyOn(atomic, 'writeAtomicBufferFile').mockImplementation(async (...args) => {
      if (args[0] === join(dir, 'drafts/resource-lifecycle/metadata.json')) throw new Error('Disk full')
      return write(...args)
    })
    await expect(service.saveSession(request(after, before))).rejects.toThrow('Disk full')
    failed.mockRestore()
    service.dispose(); service = createWorkspacePersistenceService(options)
    const restored = (await service.loadSession())?.workspaces.find(item => item.rootPath === rootPath)
    expect(restored).toMatchObject({ mainFilePath: main, files: before.files, resources: before.resources })
    await expect(readFile(join(dir, 'drafts/resource-lifecycle/a-new.typ'))).rejects.toMatchObject({ code: 'ENOENT' })
    expect(await service.saveSession(request(after, restored))).toMatchObject({ status: 'saved' })
    expect(await readFile(join(dir, 'drafts/resource-lifecycle/a-new.typ'), 'utf8')).toBe('= Changed')
    await expect(readFile(join(dir, 'drafts/resource-lifecycle/main.typ'))).rejects.toMatchObject({ code: 'ENOENT' })
  } finally { vi.restoreAllMocks(); service.dispose(); await rm(dir, { recursive: true, force: true }) }
})
