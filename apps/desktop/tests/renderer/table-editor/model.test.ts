import { describe, expect, test } from 'vitest'
import type { TableEditorModel } from '@tylina/document-intelligence'

import {
  canMergeTableCells,
  clearTableCells,
  createTableCellRange,
  fillTableCells,
  insertTableColumn,
  insertTableRow,
  mergeTableCells,
  parseTabularClipboardText,
  pasteTableCells,
  removeTableColumn,
  removeTableRow,
  serializeTableCells,
  setTableHeaderRows,
  splitTableCell
} from '../../../../../packages/editor/src/table-editor/model'

describe('Table editor model', () => {
  test('inserts and deletes rows and columns at the selected cell', () => {
    const initial = {
      ...table([
        ['Name', 'Value'],
        ['Alpha', '1'],
        ['Beta', '2']
      ]),
      columnTrackOrigins: [0, 1],
      cellSourceOrigins: [[0, 1], [2, 3], [4, 5]]
    }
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
    expect(withColumn.columnTrackOrigins).toEqual([0, null, 1])
    expect(withColumn.cellSourceOrigins).toEqual([
      [0, null, 1],
      [2, null, 3],
      [null, null, null],
      [4, null, 5]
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
    const initial = {
      ...table([['Name', 'Value'], ['Alpha', '1']]),
      columnTrackOrigins: [0, 1]
    }
    const pasted = pasteTableCells(initial, 1, 1, '10\tReady\n20\tDone\n')

    expect(parseTabularClipboardText('10\tReady\r\n20\tDone\r\n')).toEqual([
      ['10', 'Ready'],
      ['20', 'Done']
    ])
    expect(parseTabularClipboardText('"line 1\r\nline 2"\t"He said ""yes"""')).toEqual([
      ['line 1\nline 2', 'He said "yes"']
    ])
    expect(pasted.columns).toBe(3)
    expect(pasted.columnTrackOrigins).toEqual([0, 1, null])
    expect(pasted.rows).toEqual([
      ['Name', 'Value', ''],
      ['Alpha', '10', 'Ready'],
      ['', '20', 'Done']
    ])
  })

  test('clips a paste to existing cells when the provider forbids structural expansion', () => {
    const initial = table([['Name', 'Value'], ['Alpha', '1']])
    const pasted = pasteTableCells(initial, 1, 1, '10\tReady\n20\tDone', undefined, false)

    expect(pasted.columns).toBe(2)
    expect(pasted.rows).toEqual([
      ['Name', 'Value'],
      ['Alpha', '10']
    ])
  })

  test('serializes and clears rectangular spreadsheet selections without dropping spans', () => {
    const initial = {
      ...table([
        ['Name', 'Notes', 'Value'],
        ['Alpha', 'line 1\nline 2', '1'],
        ['Beta', 'He said "yes"', '2']
      ]),
      headerRows: 0,
      spans: [{ row: 0, column: 0, rowspan: 1, colspan: 2 }]
    }
    const range = createTableCellRange(
      initial,
      { row: 0, column: 0 },
      { row: 2, column: 1 }
    )

    expect(serializeTableCells(initial, range)).toBe(
      'Name\t\nAlpha\t"line 1\nline 2"\nBeta\t"He said ""yes"""'
    )
    expect(clearTableCells(initial, range)).toEqual({
      ...initial,
      rows: [
        ['', '', 'Value'],
        ['', '', '1'],
        ['', '', '2']
      ]
    })
  })

  test('fills a multi-cell selection from one pasted spreadsheet cell', () => {
    const initial = {
      ...table([['A', 'B'], ['C', 'D']]),
      headerRows: 0
    }
    const range = createTableCellRange(
      initial,
      { row: 0, column: 0 },
      { row: 1, column: 1 }
    )

    expect(pasteTableCells(initial, 0, 0, 'Ready', range).rows).toEqual([
      ['Ready', 'Ready'],
      ['Ready', 'Ready']
    ])
  })

  test('fills selected cells down or right as one spreadsheet operation', () => {
    const initial = {
      ...table([
        ['Name', 'Value', 'Status'],
        ['', '', ''],
        ['', '', '']
      ]),
      headerRows: 0
    }
    const range = createTableCellRange(
      initial,
      { row: 0, column: 0 },
      { row: 2, column: 2 }
    )

    expect(fillTableCells(initial, range, 'down').rows).toEqual([
      ['Name', 'Value', 'Status'],
      ['Name', 'Value', 'Status'],
      ['Name', 'Value', 'Status']
    ])
    expect(fillTableCells(initial, range, 'right').rows).toEqual([
      ['Name', 'Name', 'Name'],
      ['', '', ''],
      ['', '', '']
    ])

    const merged = {
      ...initial,
      spans: [{ row: 0, column: 0, rowspan: 1, colspan: 2 }]
    }
    expect(fillTableCells(merged, range, 'down')).toBe(merged)
  })

  test('merges and splits a rectangular selection without hiding cell content', () => {
    const initial = {
      ...table([['A', 'B'], ['C', 'D']]),
      cellSourceOrigins: [[0, 1], [2, 3]]
    }
    initial.headerRows = 0
    const range = createTableCellRange(
      initial,
      { row: 0, column: 0 },
      { row: 1, column: 1 }
    )

    expect(canMergeTableCells(initial, range)).toBe(true)
    const merged = mergeTableCells(initial, range)
    expect(merged.spans).toEqual([{
      row: 0,
      column: 0,
      rowspan: 2,
      colspan: 2
    }])
    expect(merged.rows).toEqual([['A \\\nB \\\nC \\\nD', ''], ['', '']])
    expect(merged.cellSourceOrigins).toEqual([[null, null], [null, null]])
    expect(splitTableCell(merged, 1, 1)).toEqual({ ...merged, spans: [] })
  })

  test('merges script and math cells through explicit Typst content mode transitions', () => {
    const initial: TableEditorModel = {
      ...table([['qty(1, "kV")', 'qty(3, "kV")', '$x + y$']]),
      cellModes: [['script', 'script', 'math']],
      headerRows: 0
    }
    const range = createTableCellRange(
      initial,
      { row: 0, column: 0 },
      { row: 0, column: 2 }
    )

    const merged = mergeTableCells(initial, range)

    expect(merged.rows[0][0]).toBe(
      '#(qty(1, "kV")) \\\n#(qty(3, "kV")) \\\n$x + y$'
    )
    expect(merged.cellModes).toEqual([['markup', 'markup', 'markup']])
  })

  test('rebases merged cells across structure edits and unmerges before rectangle paste', () => {
    const initial = {
      ...table([['A', ''], ['B', 'C']]),
      headerRows: 0,
      spans: [{ row: 0, column: 0, rowspan: 1, colspan: 2 }]
    }

    const inserted = insertTableRow(insertTableColumn(initial, 1), 0)
    expect(inserted.spans).toEqual([{
      row: 1,
      column: 0,
      rowspan: 1,
      colspan: 3
    }])
    expect(removeTableRow(removeTableColumn(inserted, 1), 0).spans).toEqual(initial.spans)

    const pasted = pasteTableCells(initial, 0, 1, 'X\tY')
    expect(pasted.spans).toEqual([])
    expect(pasted.rows[0]).toEqual(['A', 'X', 'Y'])
  })

  test('preserves anchor content when deleting the first row or column of a span', () => {
    const rowSpan = {
      ...table([['A', 'B'], ['', 'C'], ['D', 'E']]),
      headerRows: 0,
      spans: [{ row: 0, column: 0, rowspan: 2, colspan: 1 }]
    }
    const columnSpan = {
      ...table([['A', '', 'B'], ['C', 'D', 'E']]),
      headerRows: 0,
      spans: [{ row: 0, column: 0, rowspan: 1, colspan: 2 }]
    }

    expect(removeTableRow(rowSpan, 0)).toMatchObject({
      rows: [['A', 'C'], ['D', 'E']],
      spans: []
    })
    expect(removeTableColumn(columnSpan, 0)).toMatchObject({
      rows: [['A', 'B'], ['D', 'E']],
      spans: []
    })
  })

  test('does not create or retain a merged cell across the header boundary', () => {
    const initial = {
      ...table([['A', 'B'], ['C', 'D']]),
      spans: [{ row: 0, column: 0, rowspan: 2, colspan: 1 }]
    }
    const range = createTableCellRange(
      { ...initial, spans: [] },
      { row: 0, column: 0 },
      { row: 1, column: 1 }
    )

    expect(canMergeTableCells(initial, range)).toBe(false)
    expect(setTableHeaderRows({ ...initial, headerRows: 0 }, 1).spans).toEqual([])
  })
})

function table(rows: string[][]): TableEditorModel {
  return {
    columns: rows[0].length,
    rows,
    spans: [],
    headerRows: 1,
    preset: 'header',
    figure: false,
    caption: 'Table caption'
  }
}
