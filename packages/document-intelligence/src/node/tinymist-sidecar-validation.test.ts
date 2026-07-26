import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '../index'
import { createTinymistSidecarClient } from './tinymist-sidecar-provider'

const repoRootPath = fileURLToPath(new URL('../../../../', import.meta.url))
const mainFilePath = '/workspace/main.typ'

describe('Tinymist sidecar workspace validation', () => {
  test('reports a draft compile error without terminating the long-lived session', async () => {
    const invalidWorkspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: '#missing-function()' }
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

    try {
      await expect(client.validateWorkspace({ workspace: invalidWorkspace })).resolves.toEqual({
        valid: false,
        error: expect.stringContaining('failed to compile Typst source')
      })
      await expect(client.validateWorkspace({ workspace: validWorkspace })).resolves.toEqual({
        valid: true
      })
    } finally {
      client.dispose()
    }
  }, 60_000)
})
