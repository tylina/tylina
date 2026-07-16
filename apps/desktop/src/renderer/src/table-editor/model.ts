import type { TableEditorModel } from '@tylina/document-intelligence'

export const TABLE_EDITOR_MAX_COLUMNS = 24
export const TABLE_EDITOR_MAX_ROWS = 200

export function insertTableRow(model: TableEditorModel, index: number): TableEditorModel {
  if (model.rows.length >= TABLE_EDITOR_MAX_ROWS) return model
  const insertionIndex = clampIndex(index, model.rows.length)
  const rows = [...model.rows]
  rows.splice(insertionIndex, 0, Array.from({ length: model.columns }, () => ''))
  return {
    ...model,
    rows,
    headerRows: insertionIndex < model.headerRows ? model.headerRows + 1 : model.headerRows
  }
}

export function removeTableRow(model: TableEditorModel, index: number): TableEditorModel {
  if (model.rows.length <= 1) return model
  const removalIndex = clampItemIndex(index, model.rows.length)
  const rows = model.rows.filter((_, rowIndex) => rowIndex !== removalIndex)
  return {
    ...model,
    rows,
    headerRows: removalIndex < model.headerRows
      ? Math.max(0, model.headerRows - 1)
      : Math.min(model.headerRows, rows.length)
  }
}

export function insertTableColumn(model: TableEditorModel, index: number): TableEditorModel {
  if (model.columns >= TABLE_EDITOR_MAX_COLUMNS) return model
  const insertionIndex = clampIndex(index, model.columns)
  return {
    ...model,
    columns: model.columns + 1,
    rows: model.rows.map((row, rowIndex) => {
      const cells = [...row]
      cells.splice(
        insertionIndex,
        0,
        rowIndex < model.headerRows ? `Column ${insertionIndex + 1}` : ''
      )
      return cells
    })
  }
}

export function removeTableColumn(model: TableEditorModel, index: number): TableEditorModel {
  if (model.columns <= 1) return model
  const removalIndex = clampItemIndex(index, model.columns)
  return {
    ...model,
    columns: model.columns - 1,
    rows: model.rows.map((row) => row.filter((_, columnIndex) => columnIndex !== removalIndex))
  }
}

export function pasteTableCells(
  model: TableEditorModel,
  startRow: number,
  startColumn: number,
  clipboardText: string
): TableEditorModel {
  const pastedRows = parseTabularClipboardText(clipboardText)
  if (pastedRows.length === 0) return model
  const row = clampItemIndex(startRow, model.rows.length)
  const column = clampItemIndex(startColumn, model.columns)
  const pastedColumnCount = Math.max(...pastedRows.map((cells) => cells.length))
  const requiredRows = Math.min(TABLE_EDITOR_MAX_ROWS, row + pastedRows.length)
  const requiredColumns = Math.min(TABLE_EDITOR_MAX_COLUMNS, column + pastedColumnCount)
  const rows = Array.from({ length: Math.max(model.rows.length, requiredRows) }, (_, rowIndex) =>
    Array.from({ length: Math.max(model.columns, requiredColumns) }, (_, columnIndex) =>
      model.rows[rowIndex]?.[columnIndex] ?? ''
    )
  )

  for (let pastedRow = 0; pastedRow < pastedRows.length; pastedRow += 1) {
    const targetRow = row + pastedRow
    if (targetRow >= TABLE_EDITOR_MAX_ROWS) break
    for (let pastedColumn = 0; pastedColumn < pastedRows[pastedRow].length; pastedColumn += 1) {
      const targetColumn = column + pastedColumn
      if (targetColumn >= TABLE_EDITOR_MAX_COLUMNS) break
      rows[targetRow][targetColumn] = pastedRows[pastedRow][pastedColumn]
    }
  }

  return {
    ...model,
    columns: rows[0]?.length ?? model.columns,
    rows
  }
}

export function parseTabularClipboardText(value: string): string[][] {
  if (!value) return []
  const rows: string[][] = [[]]
  let cell = ''
  let quoted = false
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index]
    if (character === '"') {
      if (quoted && value[index + 1] === '"') {
        cell += '"'
        index += 1
      } else if (quoted || cell.length === 0) {
        quoted = !quoted
      } else {
        cell += character
      }
      continue
    }
    if (!quoted && character === '\t') {
      rows.at(-1)!.push(cell)
      cell = ''
      continue
    }
    if (!quoted && (character === '\r' || character === '\n')) {
      rows.at(-1)!.push(cell)
      cell = ''
      if (character === '\r' && value[index + 1] === '\n') index += 1
      rows.push([])
      continue
    }
    if (quoted && character === '\r') {
      cell += '\n'
      if (value[index + 1] === '\n') index += 1
      continue
    }
    cell += character
  }
  rows.at(-1)!.push(cell)
  if (rows.length > 1 && rows.at(-1)!.length === 1 && rows.at(-1)![0] === '') rows.pop()
  return rows
}

function clampIndex(index: number, length: number): number {
  return Math.max(0, Math.min(length, Number.isFinite(index) ? Math.trunc(index) : length))
}

function clampItemIndex(index: number, length: number): number {
  return Math.max(0, Math.min(length - 1, Number.isFinite(index) ? Math.trunc(index) : length - 1))
}
