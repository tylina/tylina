import type { TableEditorModel } from '@tylina/document-intelligence'

import {
  findTableCellSpan,
  type TableCellPosition,
  type TableCellRange
} from './model'

export type SpreadsheetMoveDirection =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'home'
  | 'end'
  | 'first'
  | 'last'
  | 'next'
  | 'previous'

export function spreadsheetColumnLabel(column: number): string {
  let current = Math.max(0, Math.trunc(column)) + 1
  let label = ''
  while (current > 0) {
    current -= 1
    label = String.fromCharCode(65 + (current % 26)) + label
    current = Math.floor(current / 26)
  }
  return label
}

export function formatSpreadsheetRange(range: TableCellRange): string {
  const start = formatSpreadsheetCell(range.startRow, range.startColumn)
  if (
    range.startRow === range.endRow &&
    range.startColumn === range.endColumn
  ) {
    return start
  }
  return `${start}:${formatSpreadsheetCell(range.endRow, range.endColumn)}`
}

export function spreadsheetRangeCellCount(range: TableCellRange): number {
  return (range.endRow - range.startRow + 1) *
    (range.endColumn - range.startColumn + 1)
}

export function moveSpreadsheetCell(
  model: TableEditorModel,
  position: TableCellPosition,
  direction: SpreadsheetMoveDirection
): TableCellPosition {
  const current = resolveSpreadsheetCell(model, position)
  const span = findTableCellSpan(model, current.row, current.column)
  let target = current
  if (direction === 'up') {
    target = { row: current.row - 1, column: current.column }
  } else if (direction === 'down') {
    target = {
      row: current.row + (span?.rowspan ?? 1),
      column: current.column
    }
  } else if (direction === 'left') {
    target = { row: current.row, column: current.column - 1 }
  } else if (direction === 'right') {
    target = {
      row: current.row,
      column: current.column + (span?.colspan ?? 1)
    }
  } else if (direction === 'home') {
    target = { row: current.row, column: 0 }
  } else if (direction === 'end') {
    target = { row: current.row, column: model.columns - 1 }
  } else if (direction === 'first') {
    target = { row: 0, column: 0 }
  } else if (direction === 'last') {
    target = { row: model.rows.length - 1, column: model.columns - 1 }
  } else if (direction === 'next') {
    const column = current.column + (span?.colspan ?? 1)
    target = column < model.columns
      ? { row: current.row, column }
      : {
          row: Math.min(model.rows.length - 1, current.row + 1),
          column: current.row < model.rows.length - 1 ? 0 : current.column
        }
  } else {
    target = current.column > 0
      ? { row: current.row, column: current.column - 1 }
      : {
          row: Math.max(0, current.row - 1),
          column: current.row > 0 ? model.columns - 1 : current.column
        }
  }
  return resolveSpreadsheetCell(model, target)
}

export function resolveSpreadsheetCell(
  model: TableEditorModel,
  position: TableCellPosition
): TableCellPosition {
  const row = clamp(position.row, 0, model.rows.length - 1)
  const column = clamp(position.column, 0, model.columns - 1)
  const span = findTableCellSpan(model, row, column)
  return span ? { row: span.row, column: span.column } : { row, column }
}

function formatSpreadsheetCell(row: number, column: number): string {
  return `${spreadsheetColumnLabel(column)}${row + 1}`
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, Math.trunc(value)))
}
