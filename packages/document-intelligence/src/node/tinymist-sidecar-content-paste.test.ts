import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '../index'
import { createTinymistSidecarClient } from './tinymist-sidecar-provider'

const repoRootPath = fileURLToPath(new URL('../../../../', import.meta.url))
const fixturePath = fileURLToPath(new URL(
  '../../../../apps/desktop/tests/fixtures/performance/touying-complex.typ',
  import.meta.url
))
const mainFilePath = '/workspace/main.typ'

describe('Tinymist sidecar web source paste', () => {
  test('detects and validates the Touying README Full Example as exact Typst', async () => {
    const source = await readFile(fixturePath, 'utf8')
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: '' }
    })
    const client = createTinymistSidecarClient({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })

    try {
      const plan = await client.prepareContentPaste({
        workspace,
        filePath: mainFilePath,
        startOffset: 0,
        endOffset: 0,
        text: source
      })
      expect(plan.detectedFormat).toBe('typst')
      expect(plan.typstSource).toBe(source)

      const candidateWorkspace = {
        ...workspace,
        files: {
          ...workspace.files,
          [mainFilePath]: {
            ...workspace.files[mainFilePath]!,
            contents: source
          }
        }
      }
      const edit = await client.prepareSourceEdit({
        workspace: candidateWorkspace,
        filePath: mainFilePath,
        startOffset: 0,
        endOffset: source.length,
        replacement: source
      })
      expect(edit.replacement).toBe(source)
      const validation = await client.validateWorkspace({
        workspace: {
          ...candidateWorkspace,
          sourceRevision: candidateWorkspace.sourceRevision + 1,
          files: {
            ...candidateWorkspace.files,
            [mainFilePath]: {
              ...candidateWorkspace.files[mainFilePath]!,
              contents: edit.replacement
            }
          }
        }
      })
      expect(validation).toMatchObject({ valid: true })
    } finally {
      client.dispose()
    }
  }, 120_000)
})
