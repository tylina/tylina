import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

import { createWorkspaceState, type SourceCommandPlan } from '../index'
import { createTinymistSidecarClient } from './tinymist-sidecar-provider'

const repoRootPath = fileURLToPath(new URL('../../../../', import.meta.url))
const mainFilePath = '/workspace/main.typ'

describe('Tinymist sidecar document reuse', () => {
  test('discovers meaningful calls and inserts an exact example with UTF-16 offsets', async () => {
    const source = [
      '😀 Introduction',
      '',
      '#let choices(..items) = items.pos().join()',
      '#let cols(..children) = children.pos().join()',
      '',
      '#choices(-1, 0, 1, 6)',
      '',
      '#choices(-1, 0, 1, 6)',
      '',
      '#cols[Column one][Column two]',
      '',
      'Inline #strong[noise].',
      '',
      '目标'
    ].join('\n')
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
      const items = await client.documentReuseItems({ workspace, filePath: mainFilePath })
      expect(items.map((item) => item.callee)).toEqual(['choices', 'cols'])
      expect(items[0]).toMatchObject({
        summary: '-1 · 0 · 1 · 6',
        occurrenceCount: 2
      })
      expect(source.slice(items[0].range.start.offset, items[0].range.end.offset))
        .toBe('#choices(-1, 0, 1, 6)')
      expect(items.some((item) => item.callee === 'strong')).toBe(false)

      const targetStart = source.indexOf('目标')
      const plan = await client.prepareDocumentReuseInsertion({
        workspace,
        filePath: mainFilePath,
        itemId: items[0].id,
        targetSource: source,
        startOffset: targetStart,
        endOffset: targetStart + '目标'.length
      })
      expect(plan).toMatchObject({
        edits: [{
          startOffset: targetStart,
          endOffset: targetStart + '目标'.length,
          replacement: '#choices(-1, 0, 1, 6)'
        }]
      })
      expect(applyPlan(source, plan!)).toContain(
        'Inline #strong[noise].\n\n#choices(-1, 0, 1, 6)'
      )
    } finally {
      client.dispose()
    }
  }, 60_000)
})

function applyPlan(source: string, plan: SourceCommandPlan): string {
  return [...plan.edits]
    .sort((left, right) => right.startOffset - left.startOffset)
    .reduce(
      (result, edit) =>
        result.slice(0, edit.startOffset) + edit.replacement + result.slice(edit.endOffset),
      source
    )
}
