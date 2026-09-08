import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, test } from 'vitest'
import type { PersistedWorkspaceRecord, WorkspaceSessionSaveRequest } from '@tylina/editor-host/workspace-persistence'
import { createWorkspacePersistenceService } from '../../../src/main/workspace-persistence/service'

test('Draft file operations preserve virtual identities, empty folders, binary bytes and restart state', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tylina-draft-tree-'))
  const rootPath = '/drafts/file-tree', main = `${rootPath}/main.typ`, image = `${rootPath}/image.png`
  const options = { settingsFilePath: join(dir, 'settings.json'), recentFilePath: join(dir, 'recent.json'), draftsDirPath: join(dir, 'drafts') }
  let service = createWorkspacePersistenceService(options)
  const request = (workspace: PersistedWorkspaceRecord, baseline?: PersistedWorkspaceRecord): WorkspaceSessionSaveRequest => {
    const entry = { kind: 'untitled' as const, rootPath, mainFilePath: workspace.mainFilePath, label: 'Files', updatedAt: 1 }
    return { version: 2, updatedAt: 1, mode: 'split', sidebarCollapsed: false, recentEntries: [entry],
      currentWorkspace: { entry, workspaceRootPath: rootPath, activeSourceFilePath: workspace.activeSourceFilePath },
      draftWorkspace: workspace, draftBaseline: baseline }
  }
  const initial: PersistedWorkspaceRecord = { rootPath, mainFilePath: main, activeSourceFilePath: main,
    files: { [main]: { path: main, contents: '= Draft tree' } },
    resources: { [image]: { path: image, kind: 'image', contentsBase64: 'AP+A' } } }
  try {
    expect(await service.saveSession(request(initial))).toMatchObject({ status: 'saved' })
    const folder = await service.createWorkspaceEntry({ rootPath, currentMainFilePath: main,
      parentPath: rootPath, name: 'chapters', kind: 'folder' })
    expect(folder?.folders).toContain(`${rootPath}/chapters`)
    const created = await service.createWorkspaceEntry({ rootPath, currentMainFilePath: main,
      parentPath: `${rootPath}/chapters`, name: 'notes.txt', kind: 'file' })
    expect(created?.files[`${rootPath}/chapters/notes.txt`]?.contents).toBe('')
    const renamed = await service.renameWorkspaceEntry({ rootPath, currentMainFilePath: main, path: main, name: 'report.typ' })
    expect(renamed?.pathMove).toEqual({ fromPath: main, toPath: `${rootPath}/report.typ` })
    expect(renamed?.workspace.mainFilePath).toBe(`${rootPath}/report.typ`)
    const moved = await service.moveWorkspaceEntry({ rootPath, currentMainFilePath: `${rootPath}/report.typ`,
      path: `${rootPath}/report.typ`, targetParentPath: `${rootPath}/chapters` })
    expect(moved?.workspace.mainFilePath).toBe(`${rootPath}/chapters/report.typ`)
    expect(moved?.pathMove).toEqual({ fromPath: `${rootPath}/report.typ`, toPath: `${rootPath}/chapters/report.typ` })
    const deleted = await service.deleteWorkspaceEntry({ rootPath, currentMainFilePath: moved!.workspace.mainFilePath, path: image })
    expect(deleted?.resources[image]).toBeUndefined()
    expect(await service.saveSession(request(moved!.workspace, deleted!))).toMatchObject({ status: 'saved' })
    expect(await readFile(join(dir, 'drafts/file-tree/image.png'))).toEqual(Buffer.from('AP+A', 'base64'))
    const empty = await service.createWorkspaceEntry({ rootPath, currentMainFilePath: moved!.workspace.mainFilePath,
      parentPath: rootPath, name: 'empty', kind: 'folder' })
    expect(empty?.folders).toContain(`${rootPath}/empty`)
    const edited = { ...empty!, files: { ...empty!.files, [`${rootPath}/chapters/report.typ`]: {
      path: `${rootPath}/chapters/report.typ`, contents: '= Edited after moving' } } }
    expect(await service.saveSession(request(edited, empty!))).toMatchObject({ status: 'saved' })
    expect((await stat(join(dir, 'drafts/file-tree/empty'))).isDirectory()).toBe(true)
    service.dispose(); service = createWorkspacePersistenceService(options)
    const restored = (await service.loadSession())?.workspaces.find(workspace => workspace.rootPath === rootPath)
    expect(restored?.mainFilePath).toBe(`${rootPath}/chapters/report.typ`)
    expect(restored?.files[restored.mainFilePath!]?.contents).toBe('= Edited after moving')
    expect(restored?.folders).toContain(`${rootPath}/empty`)
    expect(Object.keys(restored!.files).every(path => path.startsWith(`${rootPath}/`))).toBe(true)
    await expect(service.createWorkspaceEntry({ rootPath, currentMainFilePath: restored!.mainFilePath,
      parentPath: rootPath, name: 'metadata.json', kind: 'file' })).resolves.toBeNull()
  } finally { service.dispose(); await rm(dir, { recursive: true, force: true }) }
})
