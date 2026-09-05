import { describe, expect, test } from 'vitest'
import type { DocumentReuseItem } from '@tylina/document-intelligence'

import {
  createDocumentReuseFamilies,
  searchDocumentReuseItems
} from '../../../../../packages/editor/src/quick-insert/document-reuse-model'

describe('document reuse browser model', () => {
  test('groups repeated-looking calls by component and keeps variants in document order', () => {
    const items = [
      item('question-2', 'question', '第二题', 80, 1),
      item('choices', 'choices', '-1 · 0 · 1 · 6', 55, 4),
      item('question-1', 'question', '第一题', 20, 2),
      item('notice', 'notice', '答题前请填写姓名', 5, 1)
    ]

    const families = createDocumentReuseFamilies(items)

    expect(families.map((family) => [
      family.callee,
      family.exampleCount,
      family.occurrenceCount
    ])).toEqual([
      ['choices', 1, 4],
      ['question', 2, 3],
      ['notice', 1, 1]
    ])
    expect(families[1].items.map((candidate) => candidate.summary))
      .toEqual(['第一题', '第二题'])
  })

  test('searches provider summaries across families and ranks callee matches first', () => {
    const families = createDocumentReuseFamilies([
      item('question', 'question', '集合与映射', 40, 1),
      item('notice', 'notice', 'question 使用说明', 5, 1),
      item('choices', 'choices', '集合 A · 集合 B', 60, 1)
    ])

    expect(searchDocumentReuseItems(families, 'question').map((candidate) => candidate.id))
      .toEqual(['question', 'notice'])
    expect(searchDocumentReuseItems(families, '集合').map((candidate) => candidate.id))
      .toEqual(['question', 'choices'])
    expect(searchDocumentReuseItems(families, 'missing')).toEqual([])
  })
})

function item(
  id: string,
  callee: string,
  summary: string,
  offset: number,
  occurrenceCount: number
): DocumentReuseItem {
  const filePath = '/workspace/main.typ'
  return {
    id,
    sourceRevision: 4,
    callee,
    summary,
    range: {
      filePath,
      start: { path: filePath, line: offset, column: 0, offset },
      end: { path: filePath, line: offset, column: 8, offset: offset + 8 }
    },
    occurrenceCount
  }
}
