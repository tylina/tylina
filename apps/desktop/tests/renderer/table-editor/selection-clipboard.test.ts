import { describe, expect, test } from 'vitest'

import { createSourceRangeForSelection } from '../../../../../packages/editor/src/editor/state'
import { createSelectedTableClipboardRange } from '../../../../../packages/editor/src/table-editor/selection-clipboard'

describe('Selected table clipboard projection', () => {
  test('registers TSV only when the visible selection is the complete provider table range', () => {
    const source = '#table(columns: 2, [A], [B])'
    const table = createSourceRangeForSelection({
      source,
      mainFilePath: '/workspace/main.typ',
      selection: { start: 0, end: source.length }
    })!
    const partial = createSourceRangeForSelection({
      source,
      mainFilePath: '/workspace/main.typ',
      selection: { start: source.indexOf('A'), end: source.indexOf('A') + 1 }
    })!
    const inspection = {
      model: {
        columns: 2,
        rows: [['A', 'B']],
        headerRows: 0,
        preset: 'plain' as const,
        figure: false,
        caption: ''
      },
      existing: true,
      editable: true,
      structureEditable: true,
      captionEditable: true,
      clipboardText: 'A\tB',
      range: table
    }

    expect(createSelectedTableClipboardRange({
      inspection,
      selectedRange: partial
    })).toBeNull()

    const selected = createSelectedTableClipboardRange({
      inspection,
      selectedRange: table
    })
    expect(selected?.clipboardText).toBe('A\tB')
  })
})
