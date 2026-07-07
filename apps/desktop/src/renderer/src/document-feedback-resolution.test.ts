import { createWorkspaceState } from '@tylina/document-intelligence'
import { describe, expect, test, vi } from 'vitest'

import { resolveDocumentCollapsedSourceFeedback } from './document-feedback-resolution'

describe('document collapsed source feedback resolution', () => {
  test('falls through to placeholder target when a text target has no rendered text position', async () => {
    const mainFilePath = '/workspace/main.typ'
    const source = '#rect(fill: blue)[test ]\nAfter.\n'
    const offset = source.indexOf(']\nAfter.')
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: {
        [mainFilePath]: source
      }
    })
    const range = {
      filePath: mainFilePath,
      start: { line: 0, column: offset, offset },
      end: { line: 0, column: offset, offset }
    }
    const documentIntelligence = {
      documentTargetForSourceOffset: vi.fn().mockResolvedValue({
        kind: 'text',
        range
      }),
      renderedPositionsForSourceOffset: vi.fn().mockResolvedValue([
        { pageIndex: 0, x: 120, y: 96, height: 16, kind: 'element' }
      ])
    }

    await expect(
      resolveDocumentCollapsedSourceFeedback({
        documentIntelligence,
        workspace,
        filePath: mainFilePath,
        offset
      })
    ).resolves.toEqual({
      kind: 'target',
      target: null
    })
  })
})
