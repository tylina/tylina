import { describe, expect, test } from 'vitest'
import type { TableEditorModel } from '@tylina/document-intelligence'

import {
  insertTableColumn,
  insertTableRow,
  parseTabularClipboardText,
  pasteTableCells,
  removeTableColumn,
  removeTableRow
} from '../../../src/renderer/src/table-editor/model'

describe('Table editor model', () => {
  test('inserts and deletes rows and columns at the selected cell', () => {
    const initial = table([
      ['Name', 'Value'],
      ['Alpha', '1'],
      ['Beta', '2']
    ])
    const withRow = insertTableRow(initial, 2)
    const withColumn = insertTableColumn(withRow, 1)

    expect(withRow.rows).toEqual([
      ['Name', 'Value'],
      ['Alpha', '1'],
      ['', ''],
      ['Beta', '2']
    ])
    expect(withColumn.rows).toEqual([
      ['Name', 'Column 2', 'Value'],
      ['Alpha', '', '1'],
      ['', '', ''],
      ['Beta', '', '2']
    ])
    expect(removeTableRow(removeTableColumn(withColumn, 1), 2)).toEqual(initial)
  })

  test('preserves the complete header group when inserting or deleting within it', () => {
    const initial = table([['Name', 'Value'], ['Alpha', '1']])
    const inserted = insertTableRow(initial, 0)

    expect(inserted.headerRows).toBe(2)
    expect(removeTableRow(inserted, 0).headerRows).toBe(1)
  })

  test('pastes a spreadsheet rectangle and expands the grid without a trailing blank row', () => {
    const initial = table([['Name', 'Value'], ['Alpha', '1']])
    const pasted = pasteTableCells(initial, 1, 1, '10\tReady\n20\tDone\n')

    expect(parseTabularClipboardText('10\tReady\r\n20\tDone\r\n')).toEqual([
      ['10', 'Ready'],
      ['20', 'Done']
    ])
    expect(parseTabularClipboardText('"line 1\r\nline 2"\t"He said ""yes"""')).toEqual([
      ['line 1\nline 2', 'He said "yes"']
    ])
    expect(pasted.columns).toBe(3)
    expect(pasted.rows).toEqual([
      ['Name', 'Value', ''],
      ['Alpha', '10', 'Ready'],
      ['', '20', 'Done']
    ])
  })
})

function table(rows: string[][]): TableEditorModel {
  return {
    columns: rows[0].length,
    rows,
    headerRows: 1,
    preset: 'header',
    figure: false,
    caption: 'Table caption'
  }
}
