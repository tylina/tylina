import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '../index'
import { createTinymistSidecarClient } from './tinymist-sidecar-provider'

const repoRootPath = fileURLToPath(new URL('../../../../', import.meta.url))
const mainFilePath = '/workspace/main.typ'

describe('Tinymist sidecar workspace validation', () => {
  test('reports a draft compile error without terminating the long-lived session', async () => {
    const invalidSource = '中文\n#missing-function()'
    const warningSource = '<orphan>'
    const invalidWorkspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: invalidSource }
    })
    const validWorkspace = {
      ...invalidWorkspace,
      files: {
        ...invalidWorkspace.files,
        [mainFilePath]: { path: mainFilePath, contents: '= Tylina' }
      },
      sourceRevision: invalidWorkspace.sourceRevision + 1
    }
    const client = createTinymistSidecarClient({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })
    const diskRootPath = await mkdtemp(join(tmpdir(), 'tylina-diagnostics-'))
    const diskMainFilePath = join(diskRootPath, 'main.typ')
    const diskChapterPath = join(diskRootPath, 'chapter.typ')

    try {
      const validation = await client.validateWorkspace({ workspace: invalidWorkspace })
      expect(validation).toMatchObject({
        valid: false,
        error: expect.stringContaining('failed to compile Typst source'),
        diagnosticCount: expect.any(Number),
        diagnostics: [
          expect.objectContaining({
            severity: 'error',
            message: expect.stringContaining('missing-function'),
            range: {
              filePath: mainFilePath,
              start: {
                line: 1,
                column: 1,
                offset: invalidSource.indexOf('missing-function')
              },
              end: expect.objectContaining({
                line: 1
              })
            }
          })
        ]
      })
      expect(validation.diagnosticCount).toBeGreaterThanOrEqual(1)
      expect(validation.diagnostics?.[0].range?.end.offset)
        .toBeGreaterThan(validation.diagnostics?.[0].range?.start.offset ?? 0)
      await expect(client.validateWorkspace({ workspace: validWorkspace })).resolves.toEqual({
        valid: true
      })
      await writeFile(diskMainFilePath, '#include "chapter.typ"', 'utf8')
      await writeFile(diskChapterPath, warningSource, 'utf8')
      const diskWorkspace = createWorkspaceState({
        rootPath: diskRootPath,
        mainFilePath: diskMainFilePath,
        rootAccess: 'filesystem',
        diskRevision: 'disk-1',
        files: {
          [diskMainFilePath]: '#include "chapter.typ"'
        }
      })
      const diskValidation = await client.validateWorkspace({
        workspace: diskWorkspace
      })
      expect(diskValidation.valid).toBe(true)
      expect(diskValidation.diagnostics?.[0]).toMatchObject({
        severity: 'warning',
        range: {
          filePath: diskChapterPath,
          start: {
            line: 0,
            column: 0,
            offset: 0
          }
        }
      })
    } finally {
      client.dispose()
      await rm(diskRootPath, { recursive: true, force: true })
    }
  }, 60_000)
})
