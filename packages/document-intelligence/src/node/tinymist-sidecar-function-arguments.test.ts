import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

import {
  createWorkspaceState,
  type SourceCommandPlan
} from '../index'
import { createTinymistSidecarClient } from './tinymist-sidecar-provider'

const repoRootPath = fileURLToPath(new URL('../../../../', import.meta.url))
const mainFilePath = '/workspace/main.typ'

describe('Tinymist sidecar function argument mutations', () => {
  test('removes and inserts AST arguments with UTF-16 editor offsets', async () => {
    const source = [
      '😀 中文 prefix',
      '#let cols(..children) = grid(',
      '  columns: children.pos().len(),',
      '  ..children.pos(),',
      ')',
      '#let card(body) = body',
      '#stack(dir: ltr, spacing: 0.5em)[One]',
      '#stack(card([One]), card([Two]))',
      '#cols[Column one][Column two]',
      ''
    ].join('\n')
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: source }
    })
    const stackStart = source.indexOf('#stack')
    const stackEnd = source.indexOf('\n', stackStart)
    const dirStart = source.indexOf('dir: ltr')
    const nestedCardStart = source.indexOf('card([One])')
    const nestedCardEnd = nestedCardStart + 'card([One])'.length
    const colsStart = source.indexOf('#cols')
    const colsEnd = source.indexOf('\n', colsStart)
    const client = createTinymistSidecarClient({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })

    try {
      const context = await client.inspectDocumentContext({
        workspace,
        filePath: mainFilePath,
        startOffset: stackStart,
        endOffset: stackEnd,
        includeStructuralActions: true
      })
      expect(context?.semanticSelection).toMatchObject({
        kind: 'functionCall',
        callee: 'stack'
      })
      expect(context?.semanticSelection?.arguments.slice(0, 2)).toMatchObject(
        [
          {
            kind: 'named',
            name: 'dir',
            preview: 'dir: ltr',
            valuePreview: 'ltr'
          },
          {
            kind: 'named',
            name: 'spacing',
            preview: 'spacing: 0.5em',
            valuePreview: '0.5em'
          }
        ]
      )

      const nestedContext = await client.inspectDocumentContext({
        workspace,
        filePath: mainFilePath,
        startOffset: nestedCardStart,
        endOffset: nestedCardEnd,
        includeStructuralActions: true
      })
      expect(nestedContext?.semanticSelection).toMatchObject({
        kind: 'functionCall',
        callee: 'card'
      })
      expect(nestedContext?.structuralActions).toMatchObject({
        duplicateBelow: true,
        insertBelow: false,
        delete: false
      })
      expect(nestedContext?.structuralActions?.range.start.offset).toBe(nestedCardStart)
      expect(nestedContext?.structuralActions?.range.end.offset).toBe(nestedCardEnd)

      const removePlan = await client.prepareFunctionArgumentMutation({
        workspace,
        filePath: mainFilePath,
        callStartOffset: stackStart,
        callEndOffset: stackEnd,
        mutation: {
          kind: 'remove',
          argumentStartOffset: dirStart,
          argumentEndOffset: dirStart + 'dir: ltr'.length
        }
      })
      expect(removePlan).not.toBeNull()
      const removed = applyPlan(source, removePlan!)
      expect(removed).toContain('#stack(spacing: 0.5em)[One]')
      expect(removed.slice(
        removePlan!.selectionStartOffset,
        removePlan!.selectionEndOffset
      )).toBe('#stack(spacing: 0.5em)[One]')

      const insertPlan = await client.prepareFunctionArgumentMutation({
        workspace,
        filePath: mainFilePath,
        callStartOffset: colsStart,
        callEndOffset: colsEnd,
        mutation: {
          kind: 'insertNamed',
          name: 'columns',
          value: '2'
        }
      })
      expect(insertPlan).not.toBeNull()
      const inserted = applyPlan(source, insertPlan!)
      expect(inserted).toContain('#cols(columns: 2)[Column one][Column two]')
      expect(inserted.slice(
        insertPlan!.selectionStartOffset,
        insertPlan!.selectionEndOffset
      )).toBe('#cols(columns: 2)[Column one][Column two]')
    } finally {
      client.dispose()
    }
  }, 60_000)
})

function applyPlan(source: string, plan: SourceCommandPlan): string {
  let result = source
  for (const edit of [...plan.edits].sort((left, right) => (
    right.startOffset - left.startOffset
  ))) {
    result = result.slice(0, edit.startOffset) + edit.replacement +
      result.slice(edit.endOffset)
  }
  return result
}
