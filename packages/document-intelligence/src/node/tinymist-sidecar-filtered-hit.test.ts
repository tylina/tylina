import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

import { createRenderedHit, createWorkspaceState } from '../index'
import { createTinymistSidecarClient } from './tinymist-sidecar-provider'

const repoRootPath = fileURLToPath(new URL('../../../../', import.meta.url))
const mainFilePath = '/workspace/main.typ'

describe('Tinymist sidecar filtered rendered hits', () => {
  test('skips excluded imported exact and nearest hits for ordinary point mapping', async () => {
    const templateFilePath = '/workspace/template.typ'
    const templateSource = '#let imported = [Imported template text]\n'
    const mainSource =
      '#import "template.typ": imported\n#set page(width: 240pt, height: 220pt, margin: 20pt)\n#imported\n#v(90pt)\nMain target text\n'
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: {
        [mainFilePath]: mainSource,
        [templateFilePath]: templateSource
      }
    })
    const client = createTinymistSidecarClient({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })

    try {
      const templatePositions = await client.renderedPositionsForSourceOffset({
        workspace,
        filePath: templateFilePath,
        offset: templateSource.indexOf('template')
      })
      const mainPositions = await client.renderedPositionsForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: mainSource.indexOf('target')
      })
      expect(templatePositions.length).toBeGreaterThan(0)
      expect(mainPositions.length).toBeGreaterThan(0)
      const templatePosition = templatePositions[0]
      const mainPosition = mainPositions[0]
      const blankY = templatePosition.y + 8
      expect(blankY).toBeLessThan(mainPosition.y - mainPosition.height)
      const hit = createRenderedHit({
        pageIndex: templatePosition.pageIndex,
        pagePoint: { x: templatePosition.x, y: blankY },
        pageSize: { width: 240, height: 220 },
        pageOffset: { x: 0, y: 0 },
        renderGeneration: workspace.renderGeneration,
        sourceRevision: workspace.sourceRevision
      })

      await expect(client.resolveSourceRangeForHit({
        workspace,
        hit,
        mode: 'exact'
      })).resolves.toBeNull()
      await expect(client.resolveSourceRangeForHit({
        workspace,
        hit,
        mode: 'nearest'
      })).resolves.toMatchObject({ filePath: templateFilePath })
      await expect(client.resolveSourceRangeForHit({
        workspace,
        hit,
        mode: 'nearest',
        allowedFilePaths: [mainFilePath]
      })).resolves.toMatchObject({ filePath: mainFilePath })

      const exactTemplateHit = createRenderedHit({
        ...hit,
        pagePoint: {
          x: templatePosition.x,
          y: templatePosition.y - templatePosition.height / 2
        }
      })
      await expect(client.resolveSourceRangeForHit({
        workspace,
        hit: exactTemplateHit,
        mode: 'nearest',
        allowedFilePaths: [mainFilePath]
      })).resolves.toMatchObject({ filePath: mainFilePath })
    } finally {
      client.dispose()
    }
  }, 60_000)
})
