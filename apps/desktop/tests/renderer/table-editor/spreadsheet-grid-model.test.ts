import { describe, expect, test } from 'vitest'
import type { TableEditorModel } from '@tylina/document-intelligence'

import {
  formatSpreadsheetRange,
  moveSpreadsheetCell,
  spreadsheetColumnLabel
} from '../../../../../packages/editor/src/table-editor/spreadsheet-grid-model'

describe('Table spreadsheet grid model', () => {
  test('uses familiar spreadsheet coordinates for cells and ranges', () => {
    expect(spreadsheetColumnLabel(0)).toBe('A')
    expect(spreadsheetColumnLabel(23)).toBe('X')
    expect(formatSpreadsheetRange({
      startRow: 0,
      endRow: 0,
      startColumn: 0,
      endColumn: 0
    })).toBe('A1')
    expect(formatSpreadsheetRange({
      startRow: 1,
      endRow: 3,
      startColumn: 2,
      endColumn: 4
    })).toBe('C2:E4')
  })

  test('moves over merged cells and resolves covered positions to their anchor', () => {
    const model: TableEditorModel = {
      columns: 4,
      rows: [
        ['A', '', 'C', 'D'],
        ['E', 'F', 'G', 'H'],
        ['I', 'J', 'K', 'L']
      ],
      spans: [{ row: 0, column: 0, rowspan: 1, colspan: 2 }],
      headerRows: 0,
      preset: 'plain',
      figure: false,
      caption: ''
    }

    expect(moveSpreadsheetCell(model, { row: 0, column: 0 }, 'right'))
      .toEqual({ row: 0, column: 2 })
    expect(moveSpreadsheetCell(model, { row: 0, column: 1 }, 'down'))
      .toEqual({ row: 1, column: 0 })
    expect(moveSpreadsheetCell(model, { row: 1, column: 2 }, 'up'))
      .toEqual({ row: 0, column: 2 })
    expect(moveSpreadsheetCell(model, { row: 2, column: 2 }, 'first'))
      .toEqual({ row: 0, column: 0 })
    expect(moveSpreadsheetCell(model, { row: 0, column: 0 }, 'last'))
      .toEqual({ row: 2, column: 3 })
  })
})
