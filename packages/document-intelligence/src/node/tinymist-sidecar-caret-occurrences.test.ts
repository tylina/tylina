import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '../index'
import { createTinymistSidecarClient } from './tinymist-sidecar-provider'

const repoRootPath = fileURLToPath(new URL('../../../../', import.meta.url))
const mainFilePath = '/workspace/main.typ'

describe('Tinymist sidecar caret occurrences', () => {
  test('preserves soft-wrap affinity metadata across the JSON client boundary', async () => {
    const source = '#set page(width: 360pt, height: 560pt, margin: 22pt)\n' +
      '#set text(size: 10pt)\n' +
      '#block(width: 80pt)[\n' +
      '  #set text(size: 20pt)\n' +
      '  Alpha beta\n' +
      ']\n'
    const offset = source.indexOf('beta')
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: source }
    })
    const client = createTinymistSidecarClient({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })

    try {
      const positions = await client.renderedPositionsForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset
      })

      expect(positions).toHaveLength(2)
      expect(new Set(positions.map((position) => position.occurrenceId)).size).toBe(1)
      expect(positions.map((position) => position.caretAffinity)).toEqual([
        'upstream',
        'downstream'
      ])
    } finally {
      client.dispose()
    }
  }, 60_000)
})
