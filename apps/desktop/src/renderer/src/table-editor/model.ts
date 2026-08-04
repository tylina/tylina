import type {
  TableCellContentMode,
  TableEditorModel,
  TableEditorSpan
} from '@tylina/document-intelligence'

export const TABLE_EDITOR_MAX_COLUMNS = 24
export const TABLE_EDITOR_MAX_ROWS = 200

export interface TableCellPosition {
  row: number
  column: number
}

export interface TableCellRange {
  startRow: number
  endRow: number
  startColumn: number
  endColumn: number
}

export type TableFillDirection = 'down' | 'right'

export function tableSpans(model: TableEditorModel): readonly TableEditorSpan[] {
  return model.spans ?? []
}

function tableColumnTrackOrigins(
  model: TableEditorModel
): Array<number | null> | undefined {
  return model.columnTrackOrigins?.length === model.columns
    ? [...model.columnTrackOrigins]
    : undefined
}

function tableCellSourceOrigins(
  model: TableEditorModel
): Array<Array<number | null>> | undefined {
  return model.cellSourceOrigins?.length === model.rows.length &&
    model.cellSourceOrigins.every((row) => row.length === model.columns)
    ? model.cellSourceOrigins.map((row) => [...row])
    : undefined
}

function tableCellModes(
  model: TableEditorModel
): TableCellContentMode[][] | undefined {
  return model.cellModes?.length === model.rows.length &&
    model.cellModes.every((row) => row.length === model.columns)
    ? model.cellModes.map((row) => [...row])
    : undefined
}

export function tableCellContentMode(
  model: TableEditorModel,
  row: number,
  column: number
): TableCellContentMode {
  return model.cellModes?.[row]?.[column] ?? 'markup'
}

export function findTableCellSpan(
  model: TableEditorModel,
  row: number,
  column: number
): TableEditorSpan | undefined {
  return tableSpans(model).find((span) => spanCovers(span, row, column))
}

export function createTableCellRange(
  model: TableEditorModel,
  anchor: TableCellPosition,
  focus: TableCellPosition
): TableCellRange {
  let range = normalizeRange(model, {
    startRow: anchor.row,
    endRow: focus.row,
    startColumn: anchor.column,
    endColumn: focus.column
  })
  let changed = true
  while (changed) {
    changed = false
    for (const span of tableSpans(model)) {
      if (!spanIntersectsRange(span, range) || spanWithinRange(span, range)) continue
      range = normalizeRange(model, {
        startRow: Math.min(range.startRow, span.row),
        endRow: Math.max(range.endRow, span.row + span.rowspan - 1),
        startColumn: Math.min(range.startColumn, span.column),
        endColumn: Math.max(range.endColumn, span.column + span.colspan - 1)
      })
      changed = true
    }
  }
  return range
}

export function isTableCellInRange(
  range: TableCellRange,
  row: number,
  column: number
): boolean {
  return row >= range.startRow && row <= range.endRow &&
    column >= range.startColumn && column <= range.endColumn
}

export function canMergeTableCells(model: TableEditorModel, range: TableCellRange): boolean {
  const selected = normalizeRange(model, range)
  if (selected.startRow === selected.endRow && selected.startColumn === selected.endColumn) {
    return false
  }
  if (selected.startRow < model.headerRows && selected.endRow >= model.headerRows) return false

  let sourceCellCount = 0
  for (let row = selected.startRow; row <= selected.endRow; row += 1) {
    for (let column = selected.startColumn; column <= selected.endColumn; column += 1) {
      const span = findTableCellSpan(model, row, column)
      if (!span || (span.row === row && span.column === column)) sourceCellCount += 1
    }
  }
  return sourceCellCount > 1 && tableSpans(model).every((span) =>
    !spanIntersectsRange(span, selected) || spanWithinRange(span, selected)
  )
}

export function mergeTableCells(model: TableEditorModel, range: TableCellRange): TableEditorModel {
  const selected = normalizeRange(model, range)
  if (!canMergeTableCells(model, selected)) return model

  const rows = model.rows.map((row) => [...row])
  const cellModes = tableCellModes(model)
  const cellSourceOrigins = tableCellSourceOrigins(model)
  const contents: string[] = []
  for (let row = selected.startRow; row <= selected.endRow; row += 1) {
    for (let column = selected.startColumn; column <= selected.endColumn; column += 1) {
      const span = findTableCellSpan(model, row, column)
      if (span && (span.row !== row || span.column !== column)) continue
      if (rows[row][column].length > 0) {
        contents.push(cellSourceAsMarkup(
          rows[row][column],
          cellModes?.[row]?.[column] ?? 'markup'
        ))
      }
      rows[row][column] = ''
      if (cellModes) cellModes[row][column] = 'markup'
      if (cellSourceOrigins) cellSourceOrigins[row][column] = null
    }
  }
  rows[selected.startRow][selected.startColumn] = contents.join(' \\\n')
  const mergedSpan: TableEditorSpan = {
    row: selected.startRow,
    column: selected.startColumn,
    rowspan: selected.endRow - selected.startRow + 1,
    colspan: selected.endColumn - selected.startColumn + 1
  }
  return normalizeCoveredCells({
    ...model,
    rows,
    ...(cellModes ? { cellModes } : {}),
    ...(cellSourceOrigins ? { cellSourceOrigins } : {}),
    spans: [
      ...tableSpans(model).filter((span) => !spanIntersectsRange(span, selected)),
      mergedSpan
    ]
  })
}

export function splitTableCell(
  model: TableEditorModel,
  row: number,
  column: number
): TableEditorModel {
  const target = findTableCellSpan(model, row, column)
  if (!target) return model
  const cellSourceOrigins = tableCellSourceOrigins(model)
  if (cellSourceOrigins) {
    for (let targetRow = target.row; targetRow < target.row + target.rowspan; targetRow += 1) {
      for (
        let targetColumn = target.column;
        targetColumn < target.column + target.colspan;
        targetColumn += 1
      ) cellSourceOrigins[targetRow][targetColumn] = null
    }
  }
  return {
    ...model,
    spans: tableSpans(model).filter((span) => span !== target),
    ...(cellSourceOrigins ? { cellSourceOrigins } : {})
  }
}

export function setTableHeaderRows(model: TableEditorModel, headerRows: number): TableEditorModel {
  const nextHeaderRows = Math.max(0, Math.min(model.rows.length, Math.trunc(headerRows)))
  return {
    ...model,
    headerRows: nextHeaderRows,
    spans: tableSpans(model).filter((span) =>
      span.row >= nextHeaderRows || span.row + span.rowspan <= nextHeaderRows
    )
  }
}

export function insertTableRow(model: TableEditorModel, index: number): TableEditorModel {
  if (model.rows.length >= TABLE_EDITOR_MAX_ROWS) return model
  const insertionIndex = clampIndex(index, model.rows.length)
  const rows = model.rows.map((row) => [...row])
  const cellModes = tableCellModes(model)
  const cellSourceOrigins = tableCellSourceOrigins(model)
  rows.splice(insertionIndex, 0, Array.from({ length: model.columns }, () => ''))
  cellModes?.splice(
    insertionIndex,
    0,
    Array.from({ length: model.columns }, () => 'markup' as const)
  )
  cellSourceOrigins?.splice(
    insertionIndex,
    0,
    Array.from({ length: model.columns }, () => null)
  )
  const spans = tableSpans(model).map((span): TableEditorSpan => {
    if (insertionIndex <= span.row) return { ...span, row: span.row + 1 }
    if (insertionIndex < span.row + span.rowspan) {
      return { ...span, rowspan: span.rowspan + 1 }
    }
    return { ...span }
  })
  return normalizeCoveredCells({
    ...model,
    rows,
    ...(cellModes ? { cellModes } : {}),
    ...(cellSourceOrigins ? { cellSourceOrigins } : {}),
    spans,
    headerRows: insertionIndex < model.headerRows ? model.headerRows + 1 : model.headerRows
  })
}

export function removeTableRow(model: TableEditorModel, index: number): TableEditorModel {
  if (model.rows.length <= 1) return model
  const removalIndex = clampItemIndex(index, model.rows.length)
  const rows = model.rows.map((row) => [...row])
  const cellModes = tableCellModes(model)
  const cellSourceOrigins = tableCellSourceOrigins(model)
  for (const span of tableSpans(model)) {
    if (span.row === removalIndex && span.rowspan > 1) {
      rows[removalIndex + 1][span.column] = rows[removalIndex][span.column]
      if (cellModes) {
        cellModes[removalIndex + 1][span.column] = cellModes[removalIndex][span.column]
      }
    }
  }
  rows.splice(removalIndex, 1)
  cellModes?.splice(removalIndex, 1)
  cellSourceOrigins?.splice(removalIndex, 1)
  const spans = tableSpans(model).flatMap((span): TableEditorSpan[] => {
    if (removalIndex < span.row) return [{ ...span, row: span.row - 1 }]
    if (removalIndex >= span.row + span.rowspan) return [{ ...span }]
    if (span.rowspan === 1) return []
    const resized = { ...span, rowspan: span.rowspan - 1 }
    return resized.rowspan === 1 && resized.colspan === 1 ? [] : [resized]
  })
  return normalizeCoveredCells({
    ...model,
    rows,
    ...(cellModes ? { cellModes } : {}),
    ...(cellSourceOrigins ? { cellSourceOrigins } : {}),
    spans,
    headerRows: removalIndex < model.headerRows
      ? Math.max(0, model.headerRows - 1)
      : Math.min(model.headerRows, rows.length)
  })
}

export function insertTableColumn(model: TableEditorModel, index: number): TableEditorModel {
  if (model.columns >= TABLE_EDITOR_MAX_COLUMNS) return model
  const insertionIndex = clampIndex(index, model.columns)
  const rows = model.rows.map((row, rowIndex) => {
    const cells = [...row]
    cells.splice(
      insertionIndex,
      0,
      rowIndex < model.headerRows ? `Column ${insertionIndex + 1}` : ''
    )
    return cells
  })
  const spans = tableSpans(model).map((span): TableEditorSpan => {
    if (insertionIndex <= span.column) return { ...span, column: span.column + 1 }
    if (insertionIndex < span.column + span.colspan) {
      return { ...span, colspan: span.colspan + 1 }
    }
    return { ...span }
  })
  const columnTrackOrigins = tableColumnTrackOrigins(model)
  const cellModes = tableCellModes(model)
  const cellSourceOrigins = tableCellSourceOrigins(model)
  for (const row of cellModes ?? []) row.splice(insertionIndex, 0, 'markup')
  for (const row of cellSourceOrigins ?? []) row.splice(insertionIndex, 0, null)
  columnTrackOrigins?.splice(insertionIndex, 0, null)
  return normalizeCoveredCells({
    ...model,
    columns: model.columns + 1,
    rows,
    spans,
    ...(cellModes ? { cellModes } : {}),
    ...(cellSourceOrigins ? { cellSourceOrigins } : {}),
    ...(columnTrackOrigins ? { columnTrackOrigins } : {})
  })
}

export function removeTableColumn(model: TableEditorModel, index: number): TableEditorModel {
  if (model.columns <= 1) return model
  const removalIndex = clampItemIndex(index, model.columns)
  const rows = model.rows.map((row) => [...row])
  const cellModes = tableCellModes(model)
  for (const span of tableSpans(model)) {
    if (span.column === removalIndex && span.colspan > 1) {
      rows[span.row][removalIndex + 1] = rows[span.row][removalIndex]
      if (cellModes) {
        cellModes[span.row][removalIndex + 1] = cellModes[span.row][removalIndex]
      }
    }
  }
  for (const row of rows) row.splice(removalIndex, 1)
  for (const row of cellModes ?? []) row.splice(removalIndex, 1)
  const spans = tableSpans(model).flatMap((span): TableEditorSpan[] => {
    if (removalIndex < span.column) return [{ ...span, column: span.column - 1 }]
    if (removalIndex >= span.column + span.colspan) return [{ ...span }]
    if (span.colspan === 1) return []
    const resized = { ...span, colspan: span.colspan - 1 }
    return resized.rowspan === 1 && resized.colspan === 1 ? [] : [resized]
  })
  const columnTrackOrigins = tableColumnTrackOrigins(model)
  const cellSourceOrigins = tableCellSourceOrigins(model)
  for (const row of cellSourceOrigins ?? []) row.splice(removalIndex, 1)
  columnTrackOrigins?.splice(removalIndex, 1)
  return normalizeCoveredCells({
    ...model,
    columns: model.columns - 1,
    rows,
    spans,
    ...(cellModes ? { cellModes } : {}),
    ...(cellSourceOrigins ? { cellSourceOrigins } : {}),
    ...(columnTrackOrigins ? { columnTrackOrigins } : {})
  })
}

export function serializeTableCells(
  model: TableEditorModel,
  range: TableCellRange
): string {
  const selected = createTableCellRange(
    model,
    { row: range.startRow, column: range.startColumn },
    { row: range.endRow, column: range.endColumn }
  )
  return Array.from(
    { length: selected.endRow - selected.startRow + 1 },
    (_, rowOffset) => {
      const row = selected.startRow + rowOffset
      return Array.from(
        { length: selected.endColumn - selected.startColumn + 1 },
        (_, columnOffset) => {
          const column = selected.startColumn + columnOffset
          const span = findTableCellSpan(model, row, column)
          const value = span && (span.row !== row || span.column !== column)
            ? ''
            : model.rows[row][column]
          return serializeClipboardCell(value)
        }
      ).join('\t')
    }
  ).join('\n')
}

export function clearTableCells(
  model: TableEditorModel,
  range: TableCellRange
): TableEditorModel {
  const selected = createTableCellRange(
    model,
    { row: range.startRow, column: range.startColumn },
    { row: range.endRow, column: range.endColumn }
  )
  const rows = model.rows.map((cells, row) => cells.map((cell, column) =>
    isTableCellInRange(selected, row, column) ? '' : cell
  ))
  const cellModes = tableCellModes(model)
  const cellSourceOrigins = tableCellSourceOrigins(model)
  for (let row = selected.startRow; row <= selected.endRow; row += 1) {
    for (let column = selected.startColumn; column <= selected.endColumn; column += 1) {
      if (cellSourceOrigins) cellSourceOrigins[row][column] = null
      if (cellModes) cellModes[row][column] = 'markup'
    }
  }
  return normalizeCoveredCells({
    ...model,
    rows,
    ...(cellModes ? { cellModes } : {}),
    ...(cellSourceOrigins ? { cellSourceOrigins } : {})
  })
}

export function canFillTableCells(
  model: TableEditorModel,
  range: TableCellRange,
  direction: TableFillDirection
): boolean {
  const selected = normalizeRange(model, range)
  const hasDestination = direction === 'down'
    ? selected.endRow > selected.startRow
    : selected.endColumn > selected.startColumn
  return hasDestination && tableSpans(model).every(
    (span) => !spanIntersectsRange(span, selected)
  )
}

export function fillTableCells(
  model: TableEditorModel,
  range: TableCellRange,
  direction: TableFillDirection
): TableEditorModel {
  const selected = normalizeRange(model, range)
  if (!canFillTableCells(model, selected, direction)) return model
  const rows = model.rows.map((cells) => [...cells])
  const cellModes = tableCellModes(model)
  const cellSourceOrigins = tableCellSourceOrigins(model)
  if (direction === 'down') {
    for (let row = selected.startRow + 1; row <= selected.endRow; row += 1) {
      for (
        let column = selected.startColumn;
        column <= selected.endColumn;
        column += 1
      ) {
        rows[row][column] = model.rows[selected.startRow][column]
        if (cellModes) {
          cellModes[row][column] = tableCellContentMode(model, selected.startRow, column)
        }
        if (cellSourceOrigins) cellSourceOrigins[row][column] = null
      }
    }
  } else {
    for (let row = selected.startRow; row <= selected.endRow; row += 1) {
      for (
        let column = selected.startColumn + 1;
        column <= selected.endColumn;
        column += 1
      ) {
        rows[row][column] = model.rows[row][selected.startColumn]
        if (cellModes) {
          cellModes[row][column] = tableCellContentMode(model, row, selected.startColumn)
        }
        if (cellSourceOrigins) cellSourceOrigins[row][column] = null
      }
    }
  }
  return {
    ...model,
    rows,
    ...(cellModes ? { cellModes } : {}),
    ...(cellSourceOrigins ? { cellSourceOrigins } : {})
  }
}

export function pasteTableCells(
  model: TableEditorModel,
  startRow: number,
  startColumn: number,
  clipboardText: string,
  selectionRange?: TableCellRange,
  allowExpansion = true
): TableEditorModel {
  const pastedRows = parseTabularClipboardText(clipboardText)
  if (pastedRows.length === 0) return model
  const row = clampItemIndex(startRow, model.rows.length)
  const column = clampItemIndex(startColumn, model.columns)
  if (
    selectionRange &&
    pastedRows.length === 1 &&
    pastedRows[0].length === 1
  ) {
    const selected = createTableCellRange(
      model,
      { row: selectionRange.startRow, column: selectionRange.startColumn },
      { row: selectionRange.endRow, column: selectionRange.endColumn }
    )
    if (
      selected.startRow !== selected.endRow ||
      selected.startColumn !== selected.endColumn
    ) {
      const value = pastedRows[0][0]
      const rows = model.rows.map((cells) => [...cells])
      const cellModes = tableCellModes(model)
      const cellSourceOrigins = tableCellSourceOrigins(model)
      for (let targetRow = selected.startRow; targetRow <= selected.endRow; targetRow += 1) {
        for (
          let targetColumn = selected.startColumn;
          targetColumn <= selected.endColumn;
          targetColumn += 1
        ) {
          const span = findTableCellSpan(model, targetRow, targetColumn)
          if (span && (span.row !== targetRow || span.column !== targetColumn)) continue
          rows[targetRow][targetColumn] = value
          if (cellModes) cellModes[targetRow][targetColumn] = 'markup'
          if (cellSourceOrigins) cellSourceOrigins[targetRow][targetColumn] = null
        }
      }
      return normalizeCoveredCells({
        ...model,
        rows,
        ...(cellModes ? { cellModes } : {}),
        ...(cellSourceOrigins ? { cellSourceOrigins } : {})
      })
    }
  }
  const pastedColumnCount = Math.max(...pastedRows.map((cells) => cells.length))
  const requiredRows = allowExpansion
    ? Math.min(TABLE_EDITOR_MAX_ROWS, row + pastedRows.length)
    : model.rows.length
  const requiredColumns = allowExpansion
    ? Math.min(TABLE_EDITOR_MAX_COLUMNS, column + pastedColumnCount)
    : model.columns
  const rows = Array.from({ length: Math.max(model.rows.length, requiredRows) }, (_, rowIndex) =>
    Array.from({ length: Math.max(model.columns, requiredColumns) }, (_, columnIndex) =>
      model.rows[rowIndex]?.[columnIndex] ?? ''
    )
  )
  const existingCellSourceOrigins = tableCellSourceOrigins(model)
  const existingCellModes = tableCellModes(model)
  const cellModes = existingCellModes
    ? Array.from({ length: rows.length }, (_, rowIndex) =>
        Array.from({ length: rows[0]?.length ?? model.columns }, (_, columnIndex) =>
          existingCellModes[rowIndex]?.[columnIndex] ?? 'markup'
        )
      )
    : undefined
  const cellSourceOrigins = existingCellSourceOrigins
    ? Array.from({ length: rows.length }, (_, rowIndex) =>
        Array.from({ length: rows[0]?.length ?? model.columns }, (_, columnIndex) =>
          existingCellSourceOrigins[rowIndex]?.[columnIndex] ?? null
        )
      )
    : undefined
  const pastedRange: TableCellRange = {
    startRow: row,
    endRow: requiredRows - 1,
    startColumn: column,
    endColumn: requiredColumns - 1
  }

  for (let pastedRow = 0; pastedRow < pastedRows.length; pastedRow += 1) {
    const targetRow = row + pastedRow
    if (targetRow >= requiredRows) break
    for (let pastedColumn = 0; pastedColumn < pastedRows[pastedRow].length; pastedColumn += 1) {
      const targetColumn = column + pastedColumn
      if (targetColumn >= requiredColumns) break
      rows[targetRow][targetColumn] = pastedRows[pastedRow][pastedColumn]
      if (cellModes) cellModes[targetRow][targetColumn] = 'markup'
      if (cellSourceOrigins) cellSourceOrigins[targetRow][targetColumn] = null
    }
  }

  const columns = rows[0]?.length ?? model.columns
  const columnTrackOrigins = tableColumnTrackOrigins(model)
  while (columnTrackOrigins && columnTrackOrigins.length < columns) {
    columnTrackOrigins.push(null)
  }

  return normalizeCoveredCells({
    ...model,
    columns,
    rows,
    spans: tableSpans(model).filter((span) => !spanIntersectsRange(span, pastedRange)),
    ...(cellModes ? { cellModes } : {}),
    ...(cellSourceOrigins ? { cellSourceOrigins } : {}),
    ...(columnTrackOrigins ? { columnTrackOrigins } : {})
  })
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

function serializeClipboardCell(value: string): string {
  if (!/[\t\r\n"]/.test(value)) return value
  return `"${value.replaceAll('"', '""')}"`
}

function normalizeCoveredCells(model: TableEditorModel): TableEditorModel {
  const rows = model.rows.map((row) => [...row])
  const cellModes = tableCellModes(model)
  for (const span of tableSpans(model)) {
    for (let row = span.row; row < span.row + span.rowspan; row += 1) {
      for (let column = span.column; column < span.column + span.colspan; column += 1) {
        if (row !== span.row || column !== span.column) {
          rows[row][column] = ''
          if (cellModes) cellModes[row][column] = 'markup'
        }
      }
    }
  }
  return { ...model, rows, ...(cellModes ? { cellModes } : {}) }
}

function cellSourceAsMarkup(value: string, mode: TableCellContentMode): string {
  switch (mode) {
    case 'markup':
      return value
    case 'script':
      return `#(${value})`
    case 'math':
      return value
  }
}

function normalizeRange(model: TableEditorModel, range: TableCellRange): TableCellRange {
  const firstRow = clampItemIndex(Math.min(range.startRow, range.endRow), model.rows.length)
  const lastRow = clampItemIndex(Math.max(range.startRow, range.endRow), model.rows.length)
  const firstColumn = clampItemIndex(
    Math.min(range.startColumn, range.endColumn),
    model.columns
  )
  const lastColumn = clampItemIndex(
    Math.max(range.startColumn, range.endColumn),
    model.columns
  )
  return {
    startRow: firstRow,
    endRow: lastRow,
    startColumn: firstColumn,
    endColumn: lastColumn
  }
}

function spanCovers(span: TableEditorSpan, row: number, column: number): boolean {
  return row >= span.row && row < span.row + span.rowspan &&
    column >= span.column && column < span.column + span.colspan
}

function spanIntersectsRange(span: TableEditorSpan, range: TableCellRange): boolean {
  return span.row <= range.endRow && span.row + span.rowspan - 1 >= range.startRow &&
    span.column <= range.endColumn && span.column + span.colspan - 1 >= range.startColumn
}

function spanWithinRange(span: TableEditorSpan, range: TableCellRange): boolean {
  return span.row >= range.startRow && span.row + span.rowspan - 1 <= range.endRow &&
    span.column >= range.startColumn && span.column + span.colspan - 1 <= range.endColumn
}

function clampIndex(index: number, length: number): number {
  return Math.max(0, Math.min(length, Number.isFinite(index) ? Math.trunc(index) : length))
}

function clampItemIndex(index: number, length: number): number {
  return Math.max(0, Math.min(length - 1, Number.isFinite(index) ? Math.trunc(index) : length - 1))
}
