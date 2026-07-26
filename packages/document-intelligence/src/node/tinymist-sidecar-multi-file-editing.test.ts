import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

import {
  createRenderedHit,
  createWorkspaceState,
  type WorkspaceState
} from '../index'
import { createTinymistSidecarClient } from './tinymist-sidecar-provider'

const repoRootPath = fileURLToPath(new URL('../../../../', import.meta.url))
const mainFilePath = '/workspace/main.typ'
const chapterOnePath = '/workspace/chapter-one.typ'
const chapterTwoPath = '/workspace/chapter-two.typ'
const mainSource = [
  '#set page(width: 320pt, height: 240pt, margin: 20pt)',
  '#include "chapter-one.typ"',
  '#pagebreak()',
  '#include "chapter-two.typ"',
  ''
].join('\n')

function workspaceWithChapters(
  chapterOneSource: string,
  chapterTwoSource: string,
  sourceRevision: number
): WorkspaceState {
  return {
    ...createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: {
        [mainFilePath]: mainSource,
        [chapterOnePath]: chapterOneSource,
        [chapterTwoPath]: chapterTwoSource
      }
    }),
    sourceRevision
  }
}

describe('Tinymist sidecar multi-file editing', () => {
  test('keeps two included chapters independently editable across consecutive updates', async () => {
    const initialChapterOne = '= Chapter One\n\nAlpha chapter body.\n'
    const initialChapterTwo = '= Chapter Two\n\nBeta chapter body.\n'
    const editedChapterOne = '= Chapter One\n\nAlpha first edit.\n'
    const editedChapterTwo = '= Chapter Two\n\nBeta second edit.\n'
    const client = createTinymistSidecarClient({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })

    const initialWorkspace = workspaceWithChapters(
      initialChapterOne,
      initialChapterTwo,
      0
    )
    const chapterOneWorkspace = workspaceWithChapters(
      editedChapterOne,
      initialChapterTwo,
      1
    )
    const chapterTwoWorkspace = workspaceWithChapters(
      editedChapterOne,
      editedChapterTwo,
      2
    )

    const expectMarkerMapsToFile = async (
      workspace: WorkspaceState,
      filePath: string,
      marker: string
    ): Promise<void> => {
      const source = workspace.files[filePath]?.contents
      expect(source).toBeDefined()
      const offset = source!.indexOf(marker) + 2
      expect(offset).toBeGreaterThanOrEqual(2)
      const pages = await client.compileToSvgPages({ workspace })
      const positions = await client.renderedPositionsForSourceOffset({
        workspace,
        filePath,
        offset
      })
      expect(positions.length).toBeGreaterThan(0)

      const position = positions[0]
      const page = pages.find((candidate) => candidate.pageIndex === position.pageIndex)
      expect(page).toBeDefined()
      const range = await client.resolveSourceRangeForHit({
        workspace,
        hit: createRenderedHit({
          pageIndex: position.pageIndex,
          pagePoint: {
            x: position.x,
            y: position.y - position.height / 2
          },
          pageSize: page!.pageSize,
          pageOffset: { x: 0, y: 0 },
          renderGeneration: workspace.renderGeneration,
          sourceRevision: workspace.sourceRevision
        })
      })

      expect(range?.filePath).toBe(filePath)
      expect(range?.start.path).toBe(filePath)
      expect(range?.end.path).toBe(filePath)
      expect(range?.start.offset).toBeLessThanOrEqual(offset)
      expect(range?.end.offset).toBeGreaterThanOrEqual(offset)
      await expect(client.documentTargetForSourceOffset({
        workspace,
        filePath,
        offset: range!.start.offset
      })).resolves.toMatchObject({
        kind: 'text',
        range: { filePath }
      })
    }

    try {
      await expectMarkerMapsToFile(initialWorkspace, chapterOnePath, 'Alpha')
      await expectMarkerMapsToFile(initialWorkspace, chapterTwoPath, 'Beta')
      await expectMarkerMapsToFile(chapterOneWorkspace, chapterOnePath, 'first edit')
      await expectMarkerMapsToFile(chapterOneWorkspace, chapterTwoPath, 'Beta')
      await expectMarkerMapsToFile(chapterTwoWorkspace, chapterOnePath, 'first edit')
      await expectMarkerMapsToFile(chapterTwoWorkspace, chapterTwoPath, 'second edit')
    } finally {
      client.dispose()
    }
  }, 60_000)
})
