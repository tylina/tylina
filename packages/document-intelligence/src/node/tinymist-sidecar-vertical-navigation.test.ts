import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '../index'
import { createTinymistSidecarClient } from './tinymist-sidecar-provider'

const repoRootPath = fileURLToPath(new URL('../../../../', import.meta.url))
const mainFilePath = '/workspace/main.typ'

describe('Tinymist sidecar vertical navigation', () => {
  test('moves down through a wrapped visual line and returns destination geometry', async () => {
    const source = '#set page(width: 150pt, height: 220pt, margin: 12pt)\n' +
      '#set text(size: 12pt)\n' +
      '😀 Alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima.\n'
    const start = source.indexOf('bravo') + 2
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
      const [origin] = await client.renderedPositionsForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: start
      })
      expect(origin).toBeDefined()
      const result = await client.documentTargetOnAdjacentVisualLine({
        workspace,
        filePath: mainFilePath,
        offset: start,
        direction: 'down',
        origin,
        preferredX: origin!.x,
        allowedFilePaths: [mainFilePath],
        context: {
          selectedStartOffset: start,
          selectedEndOffset: start,
          originStartOffset: start,
          originEndOffset: start,
          direction: 'down'
        }
      })

      expect(result?.target.kind).toBe('text')
      expect(result?.target.range.start.line).toBe(2)
      expect(result?.target.range.start.offset).toBeGreaterThan(start)
      expect(result?.position.pageIndex).toBe(0)
      expect(result?.position.y).toBeGreaterThan(origin!.y)
      expect(result?.preferredX).toBe(origin!.x)
    } finally {
      client.dispose()
    }
  }, 60_000)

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
