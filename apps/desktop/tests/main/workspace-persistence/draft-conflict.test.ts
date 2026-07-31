import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { describe, expect, test, vi } from 'vitest'

import type {
  PersistedWorkspaceRecord,
  PersistedWorkspaceSession,
  WorkspaceSessionSaveRequest
} from '../../../src/shared/workspace-persistence'
import { createWorkspacePersistenceService } from '../../../src/main/workspace-persistence/service'

const draftId = '20260706-154530'
const draftRootPath = `/drafts/${draftId}`
const draftMainFilePath = `${draftRootPath}/main.typ`
const sessionFixture: PersistedWorkspaceSession = {
  version: 1,
  updatedAt: 123,
  sidebarCollapsed: true,
  currentWorkspaceRootPath: draftRootPath,
  activeSourceFilePath: draftMainFilePath,
  mode: 'split',
  workspaces: [
    {
      rootPath: draftRootPath,
      mainFilePath: draftMainFilePath,
      activeSourceFilePath: draftMainFilePath,
      files: {
        [draftMainFilePath]: { path: draftMainFilePath, contents: '= Main\n' }
      },
      resources: {}
    }
  ],
  recentEntries: [
    {
      kind: 'untitled',
      rootPath: draftRootPath,
      mainFilePath: draftMainFilePath,
      label: 'Untitled',
      updatedAt: 123
    }
  ]
}

describe('Draft persistence conflicts', () => {
  test('does not overwrite an externally modified draft with a stale session save', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-draft-external-edit-'))
    const draftsDirPath = join(dir, 'v1', 'drafts')
    const physicalMainFilePath = join(draftsDirPath, draftId, 'main.typ')
    const changed = vi.fn()
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath,
      createWorkspaceFolderWatcher: () => ({ close: vi.fn() })
    })

    try {
      await service.saveSession(sessionFixture)
      const baselineResult = await service.refreshWorkspaceFolder({
        rootPath: draftRootPath,
        currentMainFilePath: draftMainFilePath
      })
      expect(baselineResult.status).toBe('available')
      if (baselineResult.status !== 'available') throw new Error('Draft baseline unavailable')
      await service.watchWorkspaceFolder(draftRootPath, changed)
      await writeFile(physicalMainFilePath, '= Changed by Codex\n', 'utf8')

      const saveResult = await service.saveSession(createDraftSaveRequest({
        workspace: sessionFixture.workspaces[0]!,
        baseline: baselineResult.workspace
      }))

      expect(saveResult).toEqual({
        status: 'conflict',
        rootPath: draftRootPath
      })
      await expect(readFile(physicalMainFilePath, 'utf8')).resolves.toBe(
        '= Changed by Codex\n'
      )
      expect(changed).toHaveBeenCalledWith({ rootPath: draftRootPath })
    } finally {
      service.dispose()
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('writes a locally edited draft when its accepted disk baseline still matches', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-draft-local-edit-'))
    const draftsDirPath = join(dir, 'v1', 'drafts')
    const physicalMainFilePath = join(draftsDirPath, draftId, 'main.typ')
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath
    })

    try {
      await service.saveSession(sessionFixture)
      const baselineResult = await service.refreshWorkspaceFolder({
        rootPath: draftRootPath,
        currentMainFilePath: draftMainFilePath
      })
      expect(baselineResult.status).toBe('available')
      if (baselineResult.status !== 'available') throw new Error('Draft baseline unavailable')
      const workspace = {
        ...sessionFixture.workspaces[0]!,
        files: {
          [draftMainFilePath]: {
            path: draftMainFilePath,
            contents: '= Edited in Tylina\n'
          }
        }
      }

      const saveResult = await service.saveSession(createDraftSaveRequest({
        workspace,
        baseline: baselineResult.workspace
      }))

      expect(saveResult).toEqual({ status: 'saved', workspace })
      await expect(readFile(physicalMainFilePath, 'utf8')).resolves.toBe(
        '= Edited in Tylina\n'
      )
    } finally {
      service.dispose()
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('serializes local Draft saves before the watcher reports the first write', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-draft-save-queue-'))
    const draftsDirPath = join(dir, 'v1', 'drafts')
    const physicalMainFilePath = join(draftsDirPath, draftId, 'main.typ')
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath
    })

    try {
      await service.saveSession(sessionFixture)
      const baselineResult = await service.refreshWorkspaceFolder({
        rootPath: draftRootPath,
        currentMainFilePath: draftMainFilePath
      })
      expect(baselineResult.status).toBe('available')
      if (baselineResult.status !== 'available') throw new Error('Draft baseline unavailable')
      const firstLocalEdit = createDraftWorkspace('= First local edit\n')
      const latestLocalEdit = createDraftWorkspace('= Latest local edit\n')

      await service.saveSession(createDraftSaveRequest({
        workspace: firstLocalEdit,
        baseline: baselineResult.workspace
      }))
      await service.saveSession(createDraftSaveRequest({
        workspace: latestLocalEdit,
        baseline: baselineResult.workspace
      }))

      await expect(readFile(physicalMainFilePath, 'utf8')).resolves.toBe(
        '= Latest local edit\n'
      )
    } finally {
      service.dispose()
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('restores a deleted Draft main file only through the explicit recovery command', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-draft-restore-'))
    const draftsDirPath = join(dir, 'v1', 'drafts')
    const physicalMainFilePath = join(draftsDirPath, draftId, 'main.typ')
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath
    })

    try {
      await service.saveSession(sessionFixture)
      const baselineResult = await service.refreshWorkspaceFolder({
        rootPath: draftRootPath,
        currentMainFilePath: draftMainFilePath
      })
      expect(baselineResult.status).toBe('available')
      if (baselineResult.status !== 'available') throw new Error('Draft baseline unavailable')
      await rm(physicalMainFilePath)
      const workspace = createDraftWorkspace('= Edited while missing\n')

      await expect(service.restoreWorkspaceMainFile({
        workspace,
        baseline: baselineResult.workspace
      })).resolves.toMatchObject({
        status: 'restored',
        workspace: {
          files: {
            [draftMainFilePath]: { contents: '= Edited while missing\n' }
          }
        }
      })
      await expect(readFile(physicalMainFilePath, 'utf8')).resolves.toBe(
        '= Edited while missing\n'
      )
    } finally {
      service.dispose()
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('rejects Draft recovery when the request baseline belongs to another Draft', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-draft-restore-baseline-'))
    const draftsDirPath = join(dir, 'v1', 'drafts')
    const physicalMainFilePath = join(draftsDirPath, draftId, 'main.typ')
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath
    })

    try {
      await service.saveSession(sessionFixture)
      await rm(physicalMainFilePath)
      const otherRootPath = '/drafts/20260706-160000'
      const otherMainFilePath = `${otherRootPath}/main.typ`
      const otherBaseline: PersistedWorkspaceRecord = {
        rootPath: otherRootPath,
        mainFilePath: otherMainFilePath,
        activeSourceFilePath: otherMainFilePath,
        files: {
          [otherMainFilePath]: {
            path: otherMainFilePath,
            contents: '= Other Draft\n'
          }
        },
        resources: {}
      }

      await expect(service.restoreWorkspaceMainFile({
        workspace: createDraftWorkspace('= Must not be restored\n'),
        baseline: otherBaseline
      })).rejects.toThrow('matching Draft baseline')
      await expect(readFile(physicalMainFilePath, 'utf8')).rejects.toMatchObject({
        code: 'ENOENT'
      })
    } finally {
      service.dispose()
      await rm(dir, { recursive: true, force: true })
    }
  })
})

function createDraftSaveRequest({
  workspace,
  baseline
}: {
  workspace: PersistedWorkspaceRecord
  baseline: PersistedWorkspaceRecord
}): WorkspaceSessionSaveRequest {
  return {
    version: 2,
    updatedAt: 123,
    sidebarCollapsed: true,
    mode: 'document',
    currentWorkspace: {
      workspaceRootPath: draftRootPath,
      activeSourceFilePath: draftMainFilePath,
      entry: sessionFixture.recentEntries[0]!
    },
    draftWorkspace: workspace,
    draftBaseline: baseline,
    recentEntries: sessionFixture.recentEntries
  }
}

function createDraftWorkspace(contents: string): PersistedWorkspaceRecord {
  return {
    ...sessionFixture.workspaces[0]!,
    files: {
      [draftMainFilePath]: {
        path: draftMainFilePath,
        contents
      }
    }
  }
}
