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

describe('Tinymist sidecar Touying navigation', () => {
  test('keeps navigation on the text side of a generated-structure boundary', async () => {
    const source = await readFile(fixturePath, 'utf8')
    const paragraphStart = source.indexOf('Fletcher Animation in Touying:')
    const paragraphEnd = source.indexOf('\n\n#fletcher-diagram', paragraphStart)
    const filePath = mainFilePath
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath: filePath,
      files: { [filePath]: source }
    })
    const client = createTinymistSidecarClient({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })

    try {
      const [canonicalTarget, leftTarget] = await Promise.all([
        client.documentTargetForSourceOffset({
          workspace,
          filePath,
          offset: paragraphEnd
        }),
        client.documentTargetForSourceOffset({
          workspace,
          filePath,
          offset: paragraphEnd - 1,
          context: {
            selectedStartOffset: paragraphEnd,
            selectedEndOffset: paragraphEnd,
            originStartOffset: paragraphEnd,
            originEndOffset: paragraphEnd,
            direction: 'left'
          }
        })
      ])

      expect(canonicalTarget).toMatchObject({
        kind: 'text',
        range: {
          start: { offset: paragraphEnd },
          end: { offset: paragraphEnd }
        }
      })
      expect(leftTarget).toMatchObject({
        kind: 'text',
        range: {
          start: { offset: paragraphEnd - 1 },
          end: { offset: paragraphEnd - 1 }
        }
      })
    } finally {
      client.dispose()
    }
  }, 120_000)

  test('resolves the source boundary before the final continuation heading', async () => {
    const source = await readFile(fixturePath, 'utf8')
    const headingOffset = source.indexOf('== Multiple Pages')
    const anchorOffset = source.indexOf('  ]\n]\n\n\n== Multiple Pages') + 2
    const previousContentOffset = source.lastIndexOf('#lazy-v', headingOffset)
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
      const context = {
        selectedStartOffset: anchorOffset,
        selectedEndOffset: anchorOffset,
        originStartOffset: anchorOffset,
        originEndOffset: anchorOffset,
        direction: 'up' as const
      }
      const [anchorTarget, previousTarget, blankTarget] = await Promise.all([
        client.documentTargetForSourceOffset({
          workspace,
          filePath: mainFilePath,
          offset: anchorOffset - 1,
          context
        }),
        client.documentTargetForSourceOffset({
          workspace,
          filePath: mainFilePath,
          offset: previousContentOffset,
          context
        }),
        client.documentTargetForSourceOffset({
          workspace,
          filePath: mainFilePath,
          offset: previousContentOffset - 2,
          context
        })
      ])

      expect(anchorTarget).toMatchObject({
        kind: 'text',
        placeholderAnchor: true,
        range: {
          start: { offset: anchorOffset - 1 },
          end: { offset: anchorOffset - 1 }
        }
      })
      expect(previousTarget).toMatchObject({
        kind: 'visibleStructure',
        range: { start: { offset: previousContentOffset } }
      })
      expect(blankTarget).toEqual(previousTarget)
      expect(previousTarget!.range.end.offset).toBeLessThanOrEqual(headingOffset)
    } finally {
      client.dispose()
    }
  }, 120_000)

  test('resolves rejected anchor positions toward preceding rendered text', async () => {
    const source = await readFile(fixturePath, 'utf8')
    const start = source.indexOf('#theorem(title: "Euclid")')
    const end = source.indexOf('#pagebreak', start)
    const filePath = mainFilePath
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath: filePath,
      files: { [filePath]: source }
    })
    const client = createTinymistSidecarClient({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })

    try {
      const context = {
        selectedStartOffset: start,
        selectedEndOffset: end,
        originStartOffset: start - 1,
        originEndOffset: start - 1,
        direction: 'up' as const
      }
      const results = []
      for (const offset of [
        start - 6,
        start - 5,
        start - 4,
        start - 3,
        start - 2,
        start - 1,
        start,
        start + 1
      ]) {
        results.push({
          offset,
          plain: await client.documentTargetForSourceOffset({
            workspace,
            filePath,
            offset
          }),
          contextual: await client.documentTargetForSourceOffset({
            workspace,
            filePath,
            offset,
            context
          })
        })
      }
      expect(results.slice(3, 6).map(({ contextual }) => contextual)).toEqual(
        [start - 3, start - 2, start - 1].map((offset) =>
          expect.objectContaining({
            kind: 'text',
            placeholderAnchor: true,
            range: expect.objectContaining({
              start: expect.objectContaining({ offset }),
              end: expect.objectContaining({ offset })
            })
          })
        )
      )
      expect(results.slice(0, 3).map(({ contextual }) => contextual)).toEqual(
        [start - 6, start - 5, start - 4].map((offset) =>
          expect.objectContaining({
            kind: 'text',
            range: expect.objectContaining({
              start: expect.objectContaining({ offset }),
              end: expect.objectContaining({ offset })
            })
          })
        )
      )
    } finally {
      client.dispose()
    }
  }, 120_000)
})
