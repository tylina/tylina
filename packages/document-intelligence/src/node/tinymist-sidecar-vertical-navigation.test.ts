import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '../index'
import { createTinymistSidecarClient } from './tinymist-sidecar-provider'

const repoRootPath = fileURLToPath(new URL('../../../../', import.meta.url))
const mainFilePath = '/workspace/main.typ'

describe('Tinymist sidecar vertical navigation', () => {
  test('uses visual rows only for transparent source-backed text paths', async () => {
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

      const guardedSource = '#set page(width: 260pt, height: 260pt, margin: 12pt)\n' +
        'First visible line.\n' +
        '#set text(size: 18pt)\n' +
        'Second visible line.\n'
      const guardedStart = guardedSource.indexOf('visible line') + 5
      const guardedWorkspace = createWorkspaceState({
        rootPath: '/workspace',
        mainFilePath,
        files: { [mainFilePath]: guardedSource }
      })
      const [guardedOrigin] = await client.renderedPositionsForSourceOffset({
        workspace: guardedWorkspace,
        filePath: mainFilePath,
        offset: guardedStart
      })
      expect(guardedOrigin).toBeDefined()
      const guardedResult = await client.documentTargetOnAdjacentVisualLine({
        workspace: guardedWorkspace,
        filePath: mainFilePath,
        offset: guardedStart,
        direction: 'down',
        origin: guardedOrigin,
        preferredX: guardedOrigin!.x,
        allowedFilePaths: [mainFilePath],
        context: {
          selectedStartOffset: guardedStart,
          selectedEndOffset: guardedStart,
          originStartOffset: guardedStart,
          originEndOffset: guardedStart,
          direction: 'down'
        }
      })

      expect(guardedResult).toBeNull()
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
