import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, test } from 'vitest'

import { createWorkspacePersistenceService } from '../../../src/main/workspace-persistence/service'

const realTypstFilePath =
  '/Users/orangex4/workspace/typst/tylina/local/github/compiled/lilaq/elgar328__typst-bake/examples__with-package__templates__main.typ'
const realWorkspaceFolderPath =
  '/Users/orangex4/tempos-slides/skills/tempos-typst-slides-skill/templates/themes/custom-canvas/indie-bookstore'

describe('workspace persistence real path smoke', () => {
  test.runIf(existsSync(realTypstFilePath))(
    'opens the compiled Lilaq standalone Typst file without creating workspace metadata beside it',
    async () => {
      const dir = await mkdtemp(join(tmpdir(), 'tylina-real-file-smoke-'))
      const service = createWorkspacePersistenceService({
        settingsFilePath: join(dir, 'v1', 'settings.json'),
        recentFilePath: join(dir, 'v1', 'recent.json'),
        draftsDirPath: join(dir, 'v1', 'drafts'),
        selectTypstFile: async () => realTypstFilePath
      })

      try {
        const result = await service.openTypstFile()

        expect(result?.recentEntry.kind).toBe('file')
        expect(result?.recentEntry.rootPath).toBe(realTypstFilePath)
        expect(result?.workspace.mainFilePath).toBe(realTypstFilePath)
        expect(result?.workspace.files[realTypstFilePath]?.contents.length).toBeGreaterThan(0)
        expect(existsSync(join(realTypstFilePath, 'metadata.json'))).toBe(false)
      } finally {
        await rm(dir, { recursive: true, force: true })
      }
    }
  )

  test.runIf(existsSync(realWorkspaceFolderPath))(
    'opens the Tempos theme workspace folder as a real folder workspace',
    async () => {
      const dir = await mkdtemp(join(tmpdir(), 'tylina-real-workspace-smoke-'))
      const service = createWorkspacePersistenceService({
        settingsFilePath: join(dir, 'v1', 'settings.json'),
        recentFilePath: join(dir, 'v1', 'recent.json'),
        draftsDirPath: join(dir, 'v1', 'drafts'),
        selectWorkspaceFolder: async () => realWorkspaceFolderPath
      })

      try {
        const result = await service.openWorkspaceFolder()

        expect(result?.recentEntry.kind).toBe('workspace')
        expect(result?.recentEntry.rootPath).toBe(realWorkspaceFolderPath)
        expect(result?.workspace.rootPath).toBe(realWorkspaceFolderPath)
        expect(Object.keys(result?.workspace.files ?? {}).some((path) => path.endsWith('.typ'))).toBe(
          true
        )
        expect(existsSync(join(realWorkspaceFolderPath, 'metadata.json'))).toBe(false)
      } finally {
        await rm(dir, { recursive: true, force: true })
      }
    }
  )
})
