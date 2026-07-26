import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '../index'
import { createTinymistSidecarClient } from './tinymist-sidecar-provider'

const repoRootPath = fileURLToPath(new URL('../../../../', import.meta.url))
const mainFilePath = '/workspace/main.typ'

describe('Tinymist sidecar vertical navigation', () => {
  test('resolves a downward target after a CRLF blank line', async () => {
    const source = '= Slide 2\r\n\r\n#lorem(65)\r\n\r\n= Slide 3\r\n'
    const structureStart = source.indexOf('#lorem')
    const structureEnd = structureStart + '#lorem(65)'.length
    const selectedOffset = structureStart - 1
    const candidateOffset = structureStart + 1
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
      const target = await client.documentTargetForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: candidateOffset,
        context: {
          selectedStartOffset: selectedOffset,
          selectedEndOffset: selectedOffset,
          originStartOffset: selectedOffset,
          originEndOffset: selectedOffset,
          direction: 'down'
        }
      })

      expect(target?.kind).toBe('visibleStructure')
      expect(target?.range.start.offset).toBe(structureStart)
      expect(target?.range.end.offset).toBe(structureEnd)
    } finally {
      client.dispose()
    }
  }, 60_000)
})
