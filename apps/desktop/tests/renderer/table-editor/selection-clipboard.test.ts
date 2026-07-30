import { describe, expect, test } from 'vitest'

import { createSourceRangeForSelection } from '../../../src/renderer/src/editor/state'
import { readDocumentSelectionClipboardProjection } from '../../../src/renderer/src/editor/selection-clipboard-projection'
import { registerSelectedTableClipboardProjection } from '../../../src/renderer/src/table-editor/selection-clipboard'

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
      captionEditable: true,
      clipboardText: 'A\tB',
      range: table
    }

    registerSelectedTableClipboardProjection({
      inspection,
      selectedRange: partial,
      source
    })
    expect(readDocumentSelectionClipboardProjection(partial, 'A')).toBeNull()

    registerSelectedTableClipboardProjection({
      inspection,
      selectedRange: table,
      source
    })
    expect(readDocumentSelectionClipboardProjection(table, source)).toBe('A\tB')
  })
})
