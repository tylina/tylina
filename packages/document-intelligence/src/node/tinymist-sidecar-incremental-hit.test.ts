import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

import {
  createRenderedHit,
  createWorkspaceState
} from '../index'
import { createTinymistSidecarClient } from './tinymist-sidecar-provider'

const repoRootPath = fileURLToPath(new URL('../../../../', import.meta.url))
const fixturePath = fileURLToPath(new URL(
  '../../../../apps/desktop/tests/fixtures/performance/document-wysiwyg-stress.typ',
  import.meta.url
))
const mainFilePath = '/workspace/main.typ'

describe('Tinymist sidecar incremental rendered hits', () => {
  test('round-trips an exact text hit after a paragraph split', async () => {
    const source = await readFile(fixturePath, 'utf8')
    const editedSource = source.replace(
      'Stress enter target',
      'S\n\ntress enter target'
    )
    const marker = 'Stress double click target'
    const markerOffset = editedSource.indexOf(marker)
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: source }
    })
    const updatedWorkspace = {
      ...createWorkspaceState({
        rootPath: '/workspace',
        mainFilePath,
        files: { [mainFilePath]: editedSource }
      }),
      sourceRevision: 1
    }
    const client = createTinymistSidecarClient({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })

    try {
      await client.compileToIncrementalSvgFrame({
        workspace,
        full: true
      })
      await client.compileToIncrementalSvgFrame({
        workspace: updatedWorkspace,
        full: false
      })
      const boxes = await client.renderedSelectionBoxesForSourceRange({
        workspace: updatedWorkspace,
        filePath: mainFilePath,
        startOffset: markerOffset + 1,
        endOffset: markerOffset + 2
      })
      expect(boxes.length).toBeGreaterThan(0)
      const box = boxes[0]

      const range = await client.resolveSourceRangeForHit({
        workspace: updatedWorkspace,
        hit: createRenderedHit({
          pageIndex: box.pageIndex,
          pagePoint: {
            x: box.x + box.width / 2,
            y: box.y - box.height / 2
          },
          pageSize: { width: 360, height: 560 },
          pageOffset: { x: 0, y: box.pageIndex * 565 },
          renderGeneration: updatedWorkspace.renderGeneration,
          sourceRevision: updatedWorkspace.sourceRevision
        }),
        mode: 'exact'
      })

      expect(range).not.toBeNull()
      expect(range?.filePath).toBe(mainFilePath)
      expect(range?.start.offset).toBeGreaterThanOrEqual(markerOffset)
      expect(range?.end.offset).toBeLessThanOrEqual(markerOffset + marker.length)
    } finally {
      client.dispose()
    }
  }, 60_000)
})
