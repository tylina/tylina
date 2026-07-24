import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { describe, expect, test } from 'vitest'

import { createWorkspacePersistenceService } from '../../../src/main/workspace-persistence/service'
import type {
  PersistedRecentEntry,
  PersistedWorkspaceSession
} from '../../../src/shared/workspace-persistence'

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
})

function fileRecentEntry(
  mainFilePath: string,
  updatedAt: number
): PersistedRecentEntry {
  return {
    kind: 'file',
    rootPath: mainFilePath,
    mainFilePath,
    label: mainFilePath.slice(mainFilePath.lastIndexOf('/') + 1),
    updatedAt
  }
}
