import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, test } from 'vitest'

import { createWorkspacePersistenceService } from '../../../src/main/workspace-persistence/service'

describe('workspace entry mutations', () => {
  test('creates exact file names and never overwrites a rename collision', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-entry-mutations-'))
    const mainFilePath = join(rootPath, 'main.typ')
    const readmePath = join(rootPath, 'README')
    const notesPath = join(rootPath, 'notes.md')
    const existingPath = join(rootPath, 'existing.md')
    const service = createWorkspacePersistenceService({
      settingsFilePath: join(rootPath, '.tylina', 'settings.json'),
      recentFilePath: join(rootPath, '.tylina', 'recent.json'),
      draftsDirPath: join(rootPath, '.tylina', 'drafts')
    })

    try {
      await writeFile(mainFilePath, '= Main\n', 'utf8')
      await writeFile(notesPath, 'notes\n', 'utf8')
      await writeFile(existingPath, 'existing\n', 'utf8')

      const created = await service.createWorkspaceEntry({
        rootPath,
        currentMainFilePath: mainFilePath,
        parentPath: rootPath,
        name: 'README',
        kind: 'file'
      })
      expect(created?.filePaths).toContain(readmePath)
      await expect(service.readWorkspaceTextFile({ rootPath, path: readmePath }))
        .resolves.toEqual({ path: readmePath, contents: '' })

      await expect(service.renameWorkspaceEntry({
        rootPath,
        currentMainFilePath: mainFilePath,
        path: notesPath,
        name: 'existing.md'
      })).resolves.toBeNull()
      await expect(readFile(notesPath, 'utf8')).resolves.toBe('notes\n')
      await expect(readFile(existingPath, 'utf8')).resolves.toBe('existing\n')
    } finally {
      await rm(rootPath, { recursive: true, force: true })
    }
  })
})
