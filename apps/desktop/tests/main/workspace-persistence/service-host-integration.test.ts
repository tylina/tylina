import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { describe, expect, test, vi } from 'vitest'

import { writeAtomicTextFile } from '../../../src/main/workspace-persistence/atomic-file'
import { createWorkspacePersistenceService } from '../../../src/main/workspace-persistence/service'
import type {
  PersistedWorkspaceSession,
  WorkspaceFolderChangedEvent,
  WorkspaceSessionSaveRequest
} from '@tylina/editor-host/workspace-persistence'

const draftId = '20260706-154530'
const draftRootPath = `/drafts/${draftId}`
const draftMainFilePath = `${draftRootPath}/main.typ`

describe('workspace persistence host integration', () => {
  test('round-trips a workspace whose Windows-host path contains spaces and Unicode', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-unicode-workspace-'))
    const rootPath = join(dir, '中文 工作区')
    const mainFilePath = join(rootPath, '主 文件.typ')
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'app data', 'v1', 'settings.json'),
      recentFilePath: join(dir, 'app data', 'v1', 'recent.json'),
      draftsDirPath: join(dir, 'app data', 'v1', 'drafts')
    })

    try {
      await mkdir(rootPath)
      await writeFile(mainFilePath, '= 中文标题\n', 'utf8')
      const opened = await service.openTypstPath(mainFilePath)
      expect(opened?.workspace).toMatchObject({
        rootPath,
        mainFilePath
      })
      expect(opened?.workspace.files[mainFilePath]?.contents).toBe('= 中文标题\n')
    } finally {
      service.dispose()
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('refreshes an open workspace folder after files are created on disk', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-refresh-workspace-'))
    const mainFilePath = join(dir, 'main.typ')
    const exportedPdfPath = join(dir, 'main.pdf')
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath: join(dir, 'v1', 'drafts')
    })

    try {
      await writeFile(mainFilePath, '= Main\n', 'utf8')
      await writeFile(exportedPdfPath, '%PDF fixture', 'utf8')

      await expect(
        service.refreshWorkspaceFolder({
          rootPath: dir,
          currentMainFilePath: mainFilePath
        })
      ).resolves.toMatchObject({
        status: 'available',
        workspace: {
          rootPath: dir,
          mainFilePath,
          resources: {
            [exportedPdfPath]: {
              path: exportedPdfPath,
              kind: 'other'
            }
          }
        }
      })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('reports the canonical file path after an atomic save in a watched workspace', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-watch-workspace-'))
    const workspacePath = join(dir, 'workspace')
    const mainFilePath = join(workspacePath, 'main.typ')
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath: join(dir, 'v1', 'drafts')
    })
    let resolveChange: ((event: WorkspaceFolderChangedEvent) => void) | null = null
    const changed = new Promise<WorkspaceFolderChangedEvent>((resolve) => {
      resolveChange = resolve
    })

    try {
      await mkdir(workspacePath)
      await writeFile(mainFilePath, '= Before\n', 'utf8')
      await service.watchWorkspaceFolder(workspacePath, (event) => resolveChange?.(event))
      await new Promise((resolve) => setTimeout(resolve, 50))
      await writeAtomicTextFile(mainFilePath, '= After\n')

      await expect(
        Promise.race([
          changed,
          new Promise<WorkspaceFolderChangedEvent>((_resolve, reject) => {
            setTimeout(() => reject(new Error('workspace watcher timed out')), 5_000)
          })
        ])
      ).resolves.toEqual({
        rootPath: workspacePath,
        changedPaths: [mainFilePath]
      })
    } finally {
      service.dispose()
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('keeps watching while an AI deletes and recreates the workspace main file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-watch-rewrite-'))
    const workspacePath = join(dir, 'workspace')
    const mainFilePath = join(workspacePath, 'main.typ')
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath: join(dir, 'v1', 'drafts')
    })
    const changedEvents: WorkspaceFolderChangedEvent[] = []

    try {
      await mkdir(workspacePath)
      await writeFile(mainFilePath, '= Before\n', 'utf8')
      await service.watchWorkspaceFolder(workspacePath, (event) => {
        changedEvents.push(event)
      })
      await new Promise((resolve) => setTimeout(resolve, 50))

      await rm(mainFilePath)
      await waitFor(() => changedEvents.length >= 1)
      await expect(service.refreshWorkspaceFolder({
        rootPath: workspacePath,
        currentMainFilePath: mainFilePath
      })).resolves.toEqual({
        status: 'main-missing',
        mainFilePath
      })

      await writeFile(mainFilePath, '= Rewritten by AI\n', 'utf8')
      await waitFor(() => changedEvents.length >= 2)
      await expect(service.refreshWorkspaceFolder({
        rootPath: workspacePath,
        currentMainFilePath: mainFilePath
      })).resolves.toMatchObject({
        status: 'available',
        workspace: {
          rootPath: workspacePath,
          mainFilePath,
          files: {
            [mainFilePath]: {
              path: mainFilePath,
              contents: '= Rewritten by AI\n'
            }
          }
        }
      })
    } finally {
      service.dispose()
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('keeps a standalone file session alive across an AI delete and rewrite', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-rewrite-file-'))
    const mainFilePath = join(dir, 'main.typ')
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath: join(dir, 'v1', 'drafts')
    })
    const changedEvents: WorkspaceFolderChangedEvent[] = []

    try {
      await writeFile(mainFilePath, '= Before\n', 'utf8')
      await service.watchWorkspaceFolder(dir, (event) => {
        changedEvents.push(event)
      })
      await new Promise((resolve) => setTimeout(resolve, 50))

      await rm(mainFilePath)
      await waitFor(() => changedEvents.length >= 1)
      await expect(service.refreshWorkspaceFolder({
        rootPath: dir,
        currentMainFilePath: mainFilePath,
        scope: 'file'
      })).resolves.toEqual({
        status: 'main-missing',
        mainFilePath
      })

      await writeFile(mainFilePath, '= Rewritten standalone file\n', 'utf8')
      await waitFor(() => changedEvents.length >= 2)
      await expect(service.refreshWorkspaceFolder({
        rootPath: dir,
        currentMainFilePath: mainFilePath,
        scope: 'file'
      })).resolves.toMatchObject({
        status: 'available',
        workspace: {
          rootPath: dir,
          mainFilePath,
          files: {
            [mainFilePath]: {
              path: mainFilePath,
              contents: '= Rewritten standalone file\n'
            }
          }
        }
      })
    } finally {
      service.dispose()
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('observes a physical Draft edit and refuses a later stale session write', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-watch-draft-'))
    const draftsDirPath = join(dir, 'v1', 'drafts')
    const physicalMainFilePath = join(draftsDirPath, draftId, 'main.typ')
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath
    })
    const session = createDraftSession()
    let resolveChange: ((event: WorkspaceFolderChangedEvent) => void) | null = null
    const changed = new Promise<WorkspaceFolderChangedEvent>((resolve) => {
      resolveChange = resolve
    })

    try {
      await service.saveSession(session)
      const baselineResult = await service.refreshWorkspaceFolder({
        rootPath: draftRootPath,
        currentMainFilePath: draftMainFilePath
      })
      expect(baselineResult.status).toBe('available')
      if (baselineResult.status !== 'available') throw new Error('Draft baseline unavailable')
      const baseline = baselineResult.workspace
      await service.watchWorkspaceFolder(draftRootPath, (event) => resolveChange?.(event))
      await new Promise((resolve) => setTimeout(resolve, 50))
      await writeFile(physicalMainFilePath, '= Changed by Codex\n', 'utf8')

      await expect(
        Promise.race([
          changed,
          new Promise<WorkspaceFolderChangedEvent>((_resolve, reject) => {
            setTimeout(() => reject(new Error('Draft watcher timed out')), 5_000)
          })
        ])
      ).resolves.toEqual({
        rootPath: draftRootPath,
        changedPaths: [draftMainFilePath]
      })

      const staleSave: WorkspaceSessionSaveRequest = {
        version: 2,
        updatedAt: 2,
        sidebarCollapsed: true,
        mode: 'document',
        currentWorkspace: {
          workspaceRootPath: draftRootPath,
          activeSourceFilePath: draftMainFilePath,
          entry: session.recentEntries[0]!
        },
        draftWorkspace: session.workspaces[0],
        draftBaseline: baseline,
        recentEntries: session.recentEntries
      }
      await service.saveSession(staleSave)

      await expect(readFile(physicalMainFilePath, 'utf8')).resolves.toBe(
        '= Changed by Codex\n'
      )
    } finally {
      service.dispose()
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('keeps a Draft watcher alive across an AI delete and rewrite', async () => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), 'tylina-rewrite-draft-')))
    const draftsDirPath = join(dir, 'v1', 'drafts')
    const physicalMainFilePath = join(draftsDirPath, draftId, 'main.typ')
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath
    })
    const changedEvents: WorkspaceFolderChangedEvent[] = []

    try {
      await service.saveSession(createDraftSession())
      await service.watchWorkspaceFolder(draftRootPath, (event) => {
        changedEvents.push(event)
      }, [draftMainFilePath])
      // Observe a real write before testing deletion; a delay does not prove watcher readiness.
      await writeFile(physicalMainFilePath, '= Watcher ready\n')
      await waitFor(() => changedEvents.some(event => event.changedPaths?.includes(draftMainFilePath)))
      const beforeDelete = changedEvents.length
      await rm(physicalMainFilePath)
      await waitFor(() => changedEvents.length > beforeDelete)
      await expect(service.refreshWorkspaceFolder({
        rootPath: draftRootPath,
        currentMainFilePath: draftMainFilePath
      })).resolves.toEqual({
        status: 'main-missing',
        mainFilePath: draftMainFilePath
      })
      await service.saveSession(createDraftSession())
      await expect(readFile(physicalMainFilePath, 'utf8')).rejects.toMatchObject({
        code: 'ENOENT'
      })

      const beforeRewrite = changedEvents.length
      await writeFile(physicalMainFilePath, '= Rewritten Draft\n', 'utf8')
      await waitFor(() => changedEvents.slice(beforeRewrite).some(event => event.changedPaths?.includes(draftMainFilePath)))
      await expect(service.refreshWorkspaceFolder({
        rootPath: draftRootPath,
        currentMainFilePath: draftMainFilePath
      })).resolves.toMatchObject({
        status: 'available',
        workspace: {
          rootPath: draftRootPath,
          mainFilePath: draftMainFilePath,
          files: {
            [draftMainFilePath]: {
              path: draftMainFilePath,
              contents: '= Rewritten Draft\n'
            }
          }
        }
      })
    } finally {
      service.dispose()
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('delegates file info and default-open actions to the host shell', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-workspace-shell-'))
    const path = join(dir, 'main.typ')
    const showPathInfo = vi.fn(async () => undefined)
    const openPath = vi.fn(async () => undefined)
    const copyText = vi.fn(async () => undefined)
    const request = { rootPath: path, path }
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath: join(dir, 'v1', 'drafts'),
      showPathInfo,
      openPath,
      copyText
    })

    await service.showWorkspacePathInfo(request)
    await service.openWorkspacePath(request)
    await service.copyWorkspacePath(request)
    await service.copyWorkspaceText('main.typ')

    expect(showPathInfo).toHaveBeenCalledWith(path)
    expect(openPath).toHaveBeenCalledWith(path)
    expect(copyText).toHaveBeenNthCalledWith(1, path)
    expect(copyText).toHaveBeenNthCalledWith(2, 'main.typ')
  })

  test('maps Draft virtual path actions to the persisted host file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-draft-shell-'))
    const draftsDirPath = join(dir, 'v1', 'drafts')
    const persistedMainFilePath = join(draftsDirPath, draftId, 'main.typ')
    const revealPathInFinder = vi.fn(async () => undefined)
    const showPathInfo = vi.fn(async () => undefined)
    const openPath = vi.fn(async () => undefined)
    const copyText = vi.fn(async () => undefined)
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath,
      revealPathInFinder,
      showPathInfo,
      openPath,
      copyText
    })
    const request = { rootPath: draftRootPath, path: draftMainFilePath }

    try {
      await service.revealWorkspacePath(request)
      await service.showWorkspacePathInfo(request)
      await service.openWorkspacePath(request)
      await service.copyWorkspacePath(request)

      expect(revealPathInFinder).toHaveBeenCalledWith(persistedMainFilePath)
      expect(showPathInfo).toHaveBeenCalledWith(persistedMainFilePath)
      expect(openPath).toHaveBeenCalledWith(persistedMainFilePath)
      expect(copyText).toHaveBeenCalledWith(persistedMainFilePath)
    } finally {
      service.dispose()
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('renames Draft labels and moves standalone files or workspace folders on disk', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-rename-recent-'))
    const filePath = join(dir, 'chapter.typ')
    const workspacePath = join(dir, 'paper')
    const workspaceMainFilePath = join(workspacePath, 'main.typ')
    const moveAppWorkspaceData = vi.fn().mockResolvedValue(undefined)
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath: join(dir, 'v1', 'drafts'),
      now: () => 123,
      moveAppWorkspaceData
    })

    try {
      await writeFile(filePath, '= Chapter\n', 'utf8')
      await mkdir(workspacePath)
      await writeFile(workspaceMainFilePath, '= Paper\n', 'utf8')

      await expect(
        service.renameRecentEntry({
          entry: {
            kind: 'untitled',
            rootPath: draftRootPath,
            mainFilePath: draftMainFilePath,
            label: 'Untitled',
            updatedAt: 1
          },
          name: 'Research notes'
        })
      ).resolves.toMatchObject({
        entry: { kind: 'untitled', label: 'Research notes', updatedAt: 123 },
        pathMove: null
      })

      const renamedFilePath = join(dir, 'chapter-two.typ')
      await expect(
        service.renameRecentEntry({
          entry: {
            kind: 'file',
            rootPath: filePath,
            mainFilePath: filePath,
            label: 'chapter.typ',
            updatedAt: 1
          },
          name: 'chapter-two'
        })
      ).resolves.toMatchObject({
        entry: {
          kind: 'file',
          rootPath: renamedFilePath,
          mainFilePath: renamedFilePath,
          label: 'chapter-two.typ'
        },
        pathMove: { fromPath: filePath, toPath: renamedFilePath }
      })
      await expect(readFile(renamedFilePath, 'utf8')).resolves.toBe('= Chapter\n')
      expect(moveAppWorkspaceData).toHaveBeenCalledWith(filePath, renamedFilePath)

      const renamedWorkspacePath = join(dir, 'thesis')
      await expect(
        service.renameRecentEntry({
          entry: {
            kind: 'workspace',
            rootPath: workspacePath,
            mainFilePath: workspaceMainFilePath,
            label: 'paper',
            updatedAt: 1
          },
          name: 'thesis'
        })
      ).resolves.toMatchObject({
        entry: {
          kind: 'workspace',
          rootPath: renamedWorkspacePath,
          mainFilePath: join(renamedWorkspacePath, 'main.typ'),
          label: 'thesis'
        },
        pathMove: { fromPath: workspacePath, toPath: renamedWorkspacePath }
      })
      await expect(readFile(join(renamedWorkspacePath, 'main.typ'), 'utf8')).resolves.toBe(
        '= Paper\n'
      )
      expect(moveAppWorkspaceData).toHaveBeenCalledWith(workspacePath, renamedWorkspacePath)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('removing a file or workspace recent entry never deletes the user file or folder', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-delete-nondraft-'))
    const filePath = join(dir, 'scratch.typ')
    const folderPath = join(dir, 'project')
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath: join(dir, 'v1', 'drafts')
    })

    try {
      await writeFile(filePath, '= Scratch\n', 'utf8')
      await mkdir(folderPath, { recursive: true })
      await writeFile(join(folderPath, 'main.typ'), '= Main\n', 'utf8')

      await service.deleteRecentEntry({
        kind: 'file',
        rootPath: filePath,
        mainFilePath: filePath,
        label: 'scratch.typ',
        updatedAt: 1
      })
      await service.deleteRecentEntry({
        kind: 'workspace',
        rootPath: folderPath,
        mainFilePath: join(folderPath, 'main.typ'),
        label: 'project',
        updatedAt: 1
      })

      await expect(readFile(filePath, 'utf8')).resolves.toBe('= Scratch\n')
      await expect(readFile(join(folderPath, 'main.typ'), 'utf8')).resolves.toBe('= Main\n')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

async function waitFor(
  predicate: () => boolean,
  timeoutMs = 5_000
): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  throw new Error('Timed out waiting for workspace watcher state')
}

function createDraftSession(): PersistedWorkspaceSession {
  return {
    version: 1,
    updatedAt: 1,
    sidebarCollapsed: true,
    currentWorkspaceRootPath: draftRootPath,
    activeSourceFilePath: draftMainFilePath,
    mode: 'document',
    workspaces: [{
      rootPath: draftRootPath,
      mainFilePath: draftMainFilePath,
      activeSourceFilePath: draftMainFilePath,
      files: {
        [draftMainFilePath]: {
          path: draftMainFilePath,
          contents: '= Before\n'
        }
      },
      resources: {}
    }],
    recentEntries: [{
      kind: 'untitled',
      rootPath: draftRootPath,
      mainFilePath: draftMainFilePath,
      label: 'Untitled',
      updatedAt: 1
    }]
  }
}
