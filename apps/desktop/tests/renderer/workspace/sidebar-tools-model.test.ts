import { describe, expect, test } from 'vitest'

import {
  lspPositionToSourceOffset,
  normalizeDocumentOutline
} from '../../../src/renderer/src/workspace/sidebar-tools-model'

describe('workspace sidebar tools model', () => {
  test('flattens Tinymist document symbols while retaining hierarchy', () => {
    const items = normalizeDocumentOutline([{
      name: 'Chapter',
      range: { start: { line: 0, character: 0 }, end: { line: 2, character: 0 } },
      selectionRange: { start: { line: 0, character: 2 }, end: { line: 0, character: 9 } },
      children: [{
        name: 'Section',
        range: { start: { line: 1, character: 0 }, end: { line: 2, character: 0 } },
        selectionRange: { start: { line: 1, character: 3 }, end: { line: 1, character: 10 } }
      }]
    }], '/doc/main.typ')

    expect(items.map(({ name, depth }) => [name, depth])).toEqual([
      ['Chapter', 0],
      ['Section', 1]
    ])
  })

  test('converts LSP UTF-16 positions into source offsets', () => {
    expect(lspPositionToSourceOffset('中文\ntest', { line: 1, character: 2 })).toBe(5)
  })
})
