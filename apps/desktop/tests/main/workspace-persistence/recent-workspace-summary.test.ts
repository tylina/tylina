import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, test } from 'vitest'

import { createWorkspacePersistenceService } from '../../../src/main/workspace-persistence/service'

describe('recent workspace summaries', () => {
  test('refreshes the summary from the recorded main file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-open-recent-folder-'))
    const mainFilePath = join(dir, 'main.typ')
    const slidesFilePath = join(dir, 'slides.typ')
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath: join(dir, 'v1', 'drafts'),
      now: () => 100
    })

    try {
      await writeFile(mainFilePath, '= Main\n', 'utf8')
      await writeFile(slidesFilePath, '= Slides\n', 'utf8')

      await expect(service.openRecentEntry({
        kind: 'workspace',
        rootPath: dir,
        mainFilePath: slidesFilePath,
        label: 'deck',
        updatedAt: 20
      })).resolves.toMatchObject({
        workspace: {
          rootPath: dir,
          mainFilePath: slidesFilePath,
          activeSourceFilePath: slidesFilePath,
          files: {
            [mainFilePath]: { path: mainFilePath, contents: '= Main\n' },
            [slidesFilePath]: { path: slidesFilePath, contents: '= Slides\n' }
          },
          resources: {}
        },
        recentEntry: {
          kind: 'workspace',
          rootPath: dir,
          mainFilePath: slidesFilePath,
          label: 'deck',
          contentSummary: 'Slides',
          updatedAt: 100
        }
      })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('clears a stale summary when the workspace has no main file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tylina-open-recent-folder-no-main-'))
    const mainFilePath = join(dir, 'main.typ')
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(dir, 'v1', 'settings.json'),
      recentFilePath: join(dir, 'v1', 'recent.json'),
      draftsDirPath: join(dir, 'v1', 'drafts'),
      now: () => 100
    })

    try {
      await writeFile(mainFilePath, '= Main\n', 'utf8')

      await expect(service.openRecentEntry({
        kind: 'workspace',
        rootPath: dir,
        mainFilePath: null,
        label: 'deck',
        contentSummary: 'Old summary',
        updatedAt: 20
      })).resolves.toMatchObject({
        workspace: {
          rootPath: dir,
          mainFilePath: null,
          activeSourceFilePath: null
        },
        recentEntry: {
          kind: 'workspace',
          rootPath: dir,
          mainFilePath: null,
          label: 'deck',
          contentSummary: null,
          updatedAt: 100
        }
      })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
