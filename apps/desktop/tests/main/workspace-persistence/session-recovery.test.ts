import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'

import { describe, expect, test, vi } from 'vitest'

import { createWorkspacePersistenceService } from '../../../src/main/workspace-persistence/service'
import type {
  PersistedRecentEntry,
  PersistedWorkspaceSession
} from '@tylina/editor-host/workspace-persistence'

describe('workspace session recovery', () => {
  test('keeps recents and restores the first available entry when the current file disappeared', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-session-current-missing-'))
    const settingsFilePath = join(dir, 'v1', 'settings.json')
    const recentFilePath = join(dir, 'v1', 'recent.json')
    const draftsDirPath = join(dir, 'v1', 'drafts')
    const missingMainFilePath = join(dir, 'deleted-review.typ')
    const availableMainFilePath = join(dir, 'existing-document.typ')
    const currentEntry = fileRecentEntry(missingMainFilePath, 200)
    const availableEntry = fileRecentEntry(availableMainFilePath, 100)
    const service = createWorkspacePersistenceService({
      settingsFilePath,
      recentFilePath,
      draftsDirPath
    })
    const session: PersistedWorkspaceSession = {
      version: 1,
      updatedAt: 200,
      sidebarCollapsed: false,
      currentWorkspaceRootPath: dirname(missingMainFilePath),
      activeSourceFilePath: missingMainFilePath,
      mode: 'document',
      workspaces: [{
        rootPath: dirname(missingMainFilePath),
        mainFilePath: missingMainFilePath,
        activeSourceFilePath: missingMainFilePath,
        files: {
          [missingMainFilePath]: {
            path: missingMainFilePath,
            contents: '= Temporary review\n'
          }
        },
        resources: {}
      }],
      recentEntries: [currentEntry, availableEntry]
    }

    try {
      await writeFile(availableMainFilePath, '= Existing document\n', 'utf8')
      await service.saveSession(session)

      await expect(service.loadSession()).resolves.toMatchObject({
        currentWorkspaceRootPath: dirname(availableMainFilePath),
        activeSourceFilePath: availableMainFilePath,
        workspaces: [{
          mainFilePath: availableMainFilePath,
          files: {
            [availableMainFilePath]: {
              contents: '= Existing document\n'
            }
          }
        }],
        recentEntries: [currentEntry, availableEntry]
      })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('reopens a missing current file from durable Version History recovery', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-session-history-recovery-'))
    const mainFilePath = join(dir, 'deleted-review.typ')
    const entry = fileRecentEntry(mainFilePath, 200)
    const recoveredWorkspace = {
      rootPath: dirname(mainFilePath),
      mainFilePath,
      rootAccess: 'filesystem' as const,
      activeSourceFilePath: mainFilePath,
      filePaths: [mainFilePath],
      files: {
        [mainFilePath]: {
          path: mainFilePath,
          contents: '= Recovered review\n'
        }
      },
      resources: {}
    }
    const recoverWorkspace = vi.fn().mockResolvedValue(recoveredWorkspace)
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath: join(dir, 'v1', 'drafts'),
      recoverWorkspace
    })
    const session: PersistedWorkspaceSession = {
      version: 1,
      updatedAt: 200,
      sidebarCollapsed: false,
      currentWorkspaceRootPath: dirname(mainFilePath),
      activeSourceFilePath: mainFilePath,
      mode: 'document',
      workspaces: [recoveredWorkspace],
      recentEntries: [entry]
    }

    try {
      await service.saveSession(session)

      await expect(service.loadSession()).resolves.toMatchObject({
        currentWorkspaceRootPath: dirname(mainFilePath),
        workspaces: [{
          mainFilePath,
          files: {
            [mainFilePath]: { contents: '= Recovered review\n' }
          }
        }]
      })
      await expect(service.openRecentEntry(entry)).resolves.toMatchObject({
        workspace: {
          mainFilePath,
          files: {
            [mainFilePath]: { contents: '= Recovered review\n' }
          }
        }
      })
      expect(recoverWorkspace).toHaveBeenCalledWith({
        rootPath: dirname(mainFilePath),
        mainFilePath
      })
    } finally {
      service.dispose()
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('merges history recovery with the surviving workspace tree', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-session-workspace-recovery-'))
    const rootPath = join(dir, 'workspace')
    const mainFilePath = join(rootPath, 'main.typ')
    const otherFilePath = join(rootPath, 'notes.typ')
    const resourcePath = join(rootPath, 'figure.png')
    const entry: PersistedRecentEntry = {
      kind: 'workspace',
      rootPath,
      mainFilePath,
      label: 'workspace',
      updatedAt: 200
    }
    const recoveredWorkspace = {
      rootPath,
      mainFilePath,
      rootAccess: 'filesystem' as const,
      activeSourceFilePath: mainFilePath,
      filePaths: [mainFilePath],
      files: {
        [mainFilePath]: {
          path: mainFilePath,
          contents: '= Recovered main\n'
        }
      },
      resources: {}
    }
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath: join(dir, 'v1', 'drafts'),
      recoverWorkspace: vi.fn().mockResolvedValue(recoveredWorkspace)
    })
    const session: PersistedWorkspaceSession = {
      version: 1,
      updatedAt: 200,
      sidebarCollapsed: false,
      currentWorkspaceRootPath: rootPath,
      activeSourceFilePath: mainFilePath,
      mode: 'document',
      workspaces: [recoveredWorkspace],
      recentEntries: [entry]
    }

    try {
      await mkdir(rootPath)
      await writeFile(otherFilePath, '= Surviving file\n', 'utf8')
      await writeFile(resourcePath, Buffer.from([0x89, 0x50, 0x4e, 0x47]))
      await service.saveSession(session)

      await expect(service.loadSession()).resolves.toMatchObject({
        workspaces: [{
          mainFilePath,
          filePaths: expect.arrayContaining([mainFilePath, otherFilePath]),
          files: {
            [mainFilePath]: { contents: '= Recovered main\n' }
          },
          resources: {
            [resourcePath]: { kind: 'image' }
          }
        }]
      })
      await expect(service.openRecentEntry(entry)).resolves.toMatchObject({
        workspace: {
          mainFilePath,
          filePaths: expect.arrayContaining([mainFilePath, otherFilePath]),
          resources: {
            [resourcePath]: { kind: 'image' }
          }
        }
      })
    } finally {
      service.dispose()
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('keeps surviving Draft files and resources during history recovery', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-session-draft-recovery-'))
    const draftsDirPath = join(dir, 'v1', 'drafts')
    const draftId = '20260728-124700'
    const rootPath = `/drafts/${draftId}`
    const mainFilePath = `${rootPath}/main.typ`
    const notesFilePath = `${rootPath}/notes.typ`
    const resourcePath = `${rootPath}/figure.png`
    const entry: PersistedRecentEntry = {
      kind: 'untitled',
      rootPath,
      mainFilePath,
      label: 'Recovered Draft',
      updatedAt: 200
    }
    const recoveredWorkspace = {
      rootPath,
      mainFilePath,
      activeSourceFilePath: mainFilePath,
      files: {
        [mainFilePath]: {
          path: mainFilePath,
          contents: '= Recovered Draft\n'
        }
      },
      resources: {}
    }
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath,
      recoverWorkspace: vi.fn().mockResolvedValue(recoveredWorkspace)
    })
    const session: PersistedWorkspaceSession = {
      version: 1,
      updatedAt: 200,
      sidebarCollapsed: false,
      currentWorkspaceRootPath: rootPath,
      activeSourceFilePath: mainFilePath,
      mode: 'document',
      workspaces: [{
        ...recoveredWorkspace,
        files: {
          ...recoveredWorkspace.files,
          [notesFilePath]: {
            path: notesFilePath,
            contents: '= Surviving Draft note\n'
          }
        },
        resources: {
          [resourcePath]: {
            path: resourcePath,
            kind: 'image',
            contentsBase64: Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString('base64')
          }
        }
      }],
      recentEntries: [entry]
    }

    try {
      await service.saveSession(session)
      await rm(join(draftsDirPath, draftId, 'main.typ'))

      await expect(service.loadSession()).resolves.toMatchObject({
        workspaces: [{
          mainFilePath,
          files: {
            [mainFilePath]: { contents: '= Recovered Draft\n' },
            [notesFilePath]: { contents: '= Surviving Draft note\n' }
          },
          resources: {
            [resourcePath]: { kind: 'image' }
          }
        }]
      })
    } finally {
      service.dispose()
      await rm(dir, { recursive: true, force: true })
    }
  })
})

function fileRecentEntry(
  mainFilePath: string,
  updatedAt: number
): PersistedRecentEntry {
  return {
    kind: 'file',
    rootPath: mainFilePath,
    mainFilePath,
    label: basename(mainFilePath),
    updatedAt
  }
}
