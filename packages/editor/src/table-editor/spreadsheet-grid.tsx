import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type JSX,
  type KeyboardEvent,
  type MouseEvent
} from 'react'
import type { TableCellContentMode, TableEditorModel } from '@tylina/document-intelligence'
import IconArrowDown from '@tabler/icons-react/dist/esm/icons/IconArrowDown.mjs'
import IconArrowLeft from '@tabler/icons-react/dist/esm/icons/IconArrowLeft.mjs'
import IconArrowMerge from '@tabler/icons-react/dist/esm/icons/IconArrowMerge.mjs'
import IconArrowRight from '@tabler/icons-react/dist/esm/icons/IconArrowRight.mjs'
import IconArrowUp from '@tabler/icons-react/dist/esm/icons/IconArrowUp.mjs'
import IconArrowsSplit from '@tabler/icons-react/dist/esm/icons/IconArrowsSplit.mjs'
import IconColumns3 from '@tabler/icons-react/dist/esm/icons/IconColumns3.mjs'
import IconLayoutRows from '@tabler/icons-react/dist/esm/icons/IconLayoutRows.mjs'
import IconTrash from '@tabler/icons-react/dist/esm/icons/IconTrash.mjs'

import { useI18n } from '../app/locale'
import {
  TABLE_EDITOR_MAX_COLUMNS,
  TABLE_EDITOR_MAX_ROWS,
  canFillTableCells,
  canMergeTableCells,
  createTableCellRange,
  findTableCellSpan,
  isTableCellInRange,
  serializeTableCells,
  tableCellContentMode,
  type TableCellPosition,
  type TableCellRange,
  type TableFillDirection
} from './model'
import {
  formatSpreadsheetRange,
  moveSpreadsheetCell,
  resolveSpreadsheetCell,
  spreadsheetColumnLabel,
  spreadsheetRangeCellCount,
  type SpreadsheetMoveDirection
} from './spreadsheet-grid-model'
import {
  TableGridContextMenu,
  type TableGridContextMenuState
} from './spreadsheet-grid-context-menu'

export function TableSpreadsheetGrid({
  model,
  editable,
  structureEditable,
  headerEditable,
  closeDisabled,
  onCellChange,
  onCellModeChange,
  onAddRow,
  onRemoveRow,
  onAddColumn,
  onRemoveColumn,
  onHeaderChange,
  onPasteCells,
  onClearCells,
  onFillCells,
  onMergeCells,
  onSplitCell,
  onRequestClose
}: {
  model: TableEditorModel
  editable: boolean
  structureEditable: boolean
  headerEditable: boolean
  closeDisabled: boolean
  onCellChange(row: number, column: number, value: string): void
  onCellModeChange(row: number, column: number, mode: TableCellContentMode): void
  onAddRow(index?: number): void
  onRemoveRow(index?: number): void
  onAddColumn(index?: number): void
  onRemoveColumn(index?: number): void
  onHeaderChange(enabled: boolean): void
  onPasteCells(
    row: number,
    column: number,
    value: string,
    range?: TableCellRange
  ): void
  onClearCells(range: TableCellRange): void
  onFillCells(range: TableCellRange, direction: TableFillDirection): void
  onMergeCells(range: TableCellRange): void
  onSplitCell(row: number, column: number): void
  onRequestClose(): void
}): JSX.Element {
  const { t } = useI18n()
  const [activeCell, setActiveCell] = useState<TableCellPosition>({ row: 0, column: 0 })
  const [selectionAnchor, setSelectionAnchor] = useState<TableCellPosition>({
    row: 0,
    column: 0
  })
  const [editingCell, setEditingCell] = useState<string | null>(null)
  const [contextMenu, setContextMenu] = useState<TableGridContextMenuState | null>(null)
  const preserveSelectionAnchorOnFocus = useRef(false)
  const dragSelection = useRef<{
    pointerId: number
    anchor: TableCellPosition
    focus: TableCellPosition
    moved: boolean
  } | null>(null)
  const completedDragSelection = useRef(false)
  const gridRef = useRef<HTMLDivElement>(null)
  const cellRefs = useRef(new Map<string, HTMLTextAreaElement>())
  const cellPositions = useRef(
    new WeakMap<HTMLTextAreaElement, TableCellPosition>()
  )

  const activePosition = resolveSpreadsheetCell(model, activeCell)
  const resolvedSelectionAnchor = resolveSpreadsheetCell(model, selectionAnchor)
  const activeRow = activePosition.row
  const activeColumn = activePosition.column
  const selectionRange = createTableCellRange(
    model,
    resolvedSelectionAnchor,
    activePosition
  )
  const activeSpan = findTableCellSpan(model, activeRow, activeColumn)
  const mergeEnabled = canMergeTableCells(model, selectionRange)
  const selectionCrossesHeader =
    selectionRange.startRow < model.headerRows &&
    selectionRange.endRow >= model.headerRows
  const selectionCoordinate = formatSpreadsheetRange(selectionRange)
  const activeCoordinate = formatSpreadsheetRange({
    startRow: activeRow,
    endRow: activeRow,
    startColumn: activeColumn,
    endColumn: activeColumn
  })
  const selectionCount = spreadsheetRangeCellCount(selectionRange)

  useEffect(() => {
    if (
      activeCell.row !== activePosition.row ||
      activeCell.column !== activePosition.column
    ) {
      setActiveCell(activePosition)
      setEditingCell(null)
    }
    if (
      selectionAnchor.row !== resolvedSelectionAnchor.row ||
      selectionAnchor.column !== resolvedSelectionAnchor.column
    ) {
      setSelectionAnchor(resolvedSelectionAnchor)
    }
  }, [
    activeCell,
    activePosition,
    resolvedSelectionAnchor,
    selectionAnchor
  ])

  useEffect(() => {
    const extendDragSelection = (event: PointerEvent): void => {
      const drag = dragSelection.current
      if (
        !drag ||
        drag.pointerId !== event.pointerId ||
        (event.buttons & 1) === 0
      ) {
        return
      }
      const grid = gridRef.current
      const hit = document.elementFromPoint(event.clientX, event.clientY)
      let cell: HTMLTextAreaElement | null = null
      if (hit instanceof HTMLTextAreaElement) cell = hit
      else if (hit instanceof Element) {
        cell = hit.closest<HTMLTextAreaElement>('textarea')
      }
      if (!grid || !cell || !grid.contains(cell)) return
      const position = cellPositions.current.get(cell)
      if (!position) return
      const target = resolveSpreadsheetCell(model, position)
      if (sameTableCell(target, drag.focus)) return
      event.preventDefault()
      drag.focus = target
      drag.moved = true
      setSelectionAnchor(drag.anchor)
      setActiveCell(target)
      setEditingCell(null)
    }
    const finishDragSelection = (event: PointerEvent): void => {
      const drag = dragSelection.current
      if (drag && drag.pointerId === event.pointerId) {
        completedDragSelection.current = drag.moved
      }
      dragSelection.current = null
    }
    window.addEventListener('pointermove', extendDragSelection, true)
    window.addEventListener('pointerup', finishDragSelection, true)
    window.addEventListener('pointercancel', finishDragSelection, true)
    return () => {
      window.removeEventListener('pointermove', extendDragSelection, true)
      window.removeEventListener('pointerup', finishDragSelection, true)
      window.removeEventListener('pointercancel', finishDragSelection, true)
    }
  }, [model])

  useEffect(() => {
    if (!contextMenu) return
    const close = (): void => setContextMenu(null)
    const closeOnOutsidePointer = (event: PointerEvent): void => {
      if (
        event.target instanceof Element &&
        event.target.closest('.tableEditorContextMenu')
      ) {
        return
      }
      close()
    }
    window.addEventListener('pointerdown', closeOnOutsidePointer, true)
    window.addEventListener('blur', close)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('pointerdown', closeOnOutsidePointer, true)
      window.removeEventListener('blur', close)
      window.removeEventListener('resize', close)
    }
  }, [contextMenu])

  const focusCell = (
    position: TableCellPosition,
    options: { extend?: boolean; selectContents?: boolean } = {}
  ): void => {
    const target = resolveSpreadsheetCell(model, position)
    if (!options.extend) setSelectionAnchor(target)
    setActiveCell(target)
    setEditingCell(null)
    preserveSelectionAnchorOnFocus.current = true
    const input = cellRefs.current.get(cellKey(target))
    input?.focus()
    if (options.selectContents !== false) input?.select()
    preserveSelectionAnchorOnFocus.current = false
  }

  const selectRange = (
    anchor: TableCellPosition,
    focus: TableCellPosition,
    focusInput = true
  ): void => {
    const nextAnchor = resolveSpreadsheetCell(model, anchor)
    const nextFocus = resolveSpreadsheetCell(model, focus)
    setSelectionAnchor(nextAnchor)
    setActiveCell(nextFocus)
    setEditingCell(null)
    if (!focusInput) return
    preserveSelectionAnchorOnFocus.current = true
    const input = cellRefs.current.get(cellKey(nextFocus))
    input?.focus()
    input?.select()
    preserveSelectionAnchorOnFocus.current = false
  }

  const moveCell = (
    direction: SpreadsheetMoveDirection,
    extend: boolean
  ): void => {
    focusCell(moveSpreadsheetCell(model, activePosition, direction), { extend })
  }

  const copySelection = (): string => serializeTableCells(model, selectionRange)

  const handleClipboardCopy = (
    event: ClipboardEvent<HTMLTextAreaElement>,
    position: TableCellPosition
  ): boolean => {
    if (hasSelectedCellText(event.currentTarget, editingCell, position)) return false
    event.preventDefault()
    event.clipboardData.setData('text/plain', copySelection())
    return true
  }

  const handleClipboardPaste = (
    event: ClipboardEvent<HTMLTextAreaElement>,
    position: TableCellPosition
  ): void => {
    const value = event.clipboardData.getData('text/plain')
    const multiCellSelection = selectionCount > 1
    const tabular = value.includes('\t') || value.includes('\n') || value.includes('\r')
    if (!multiCellSelection && !tabular && editingCell === cellKey(position)) return
    event.preventDefault()
    onPasteCells(
      selectionRange.startRow,
      selectionRange.startColumn,
      value,
      selectionRange
    )
  }

  const handleCellKeyDown = (
    event: KeyboardEvent<HTMLTextAreaElement>,
    position: TableCellPosition
  ): void => {
    if (event.nativeEvent.isComposing) return
    const key = cellKey(position)
    if (event.key === 'F2') {
      event.preventDefault()
      setEditingCell(key)
      const end = event.currentTarget.value.length
      event.currentTarget.setSelectionRange(end, end)
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      if (contextMenu) {
        setContextMenu(null)
      } else if (editingCell === key) {
        setEditingCell(null)
        event.currentTarget.select()
      } else if (selectionCount > 1) {
        focusCell(activePosition)
      } else if (!closeDisabled) {
        onRequestClose()
      }
      return
    }
    if (editingCell === key) {
      if (event.key === 'Tab') {
        event.preventDefault()
        moveCell(event.shiftKey ? 'previous' : 'next', false)
      } else if (event.key === 'Enter' && !event.altKey) {
        event.preventDefault()
        moveCell(event.shiftKey ? 'up' : 'down', false)
      }
      return
    }
    const primary = (event.metaKey || event.ctrlKey) && !event.altKey
    const fillDirection = primary && !event.shiftKey
      ? event.key.toLowerCase() === 'd'
        ? 'down'
        : event.key.toLowerCase() === 'r'
          ? 'right'
          : null
      : null
    if (fillDirection) {
      event.preventDefault()
      if (canFillTableCells(model, selectionRange, fillDirection)) {
        onFillCells(selectionRange, fillDirection)
      }
      return
    }
    const direction = keyboardMoveDirection(event)
    if (direction) {
      event.preventDefault()
      moveCell(direction, event.shiftKey)
      return
    }
    if (event.key === 'Tab' || event.key === 'Enter') {
      event.preventDefault()
      const direction = event.key === 'Tab'
        ? event.shiftKey ? 'previous' : 'next'
        : event.shiftKey ? 'up' : 'down'
      moveCell(direction, false)
      return
    }
    if (
      editable &&
      (event.key === 'Backspace' || event.key === 'Delete')
    ) {
      event.preventDefault()
      onClearCells(selectionRange)
    }
  }

  const handleCellContextMenu = (
    event: MouseEvent<HTMLTextAreaElement>,
    position: TableCellPosition
  ): void => {
    event.preventDefault()
    if (!isTableCellInRange(selectionRange, position.row, position.column)) {
      selectRange(position, position, false)
    }
    setContextMenu({ x: event.clientX, y: event.clientY })
  }

  const closeContextMenu = (restoreFocus = false): void => {
    setContextMenu(null)
    if (!restoreFocus) return
    preserveSelectionAnchorOnFocus.current = true
    cellRefs.current.get(cellKey(activePosition))?.focus({ preventScroll: true })
    preserveSelectionAnchorOnFocus.current = false
  }

  const runContextAction = (action: () => void): void => {
    action()
    closeContextMenu(true)
  }

  return (
    <div className="tableEditorGridSurface">
      <div className="tableEditorGridToolbar">
        <label>
          <input
            type="checkbox"
            checked={model.headerRows > 0}
            disabled={!headerEditable}
            onChange={(event) => {
              const enabled = event.currentTarget.checked
              if (!enabled && selectionCrossesHeader) focusCell(activePosition)
              onHeaderChange(enabled)
            }}
          />
          {t('tableEditor.headerRow')}
        </label>
        <span className="tableEditorGridActions">
          <span role="group" aria-label={t('tableEditor.rowActions')}>
            <button type="button" title={t('tableEditor.insertRowAbove')} disabled={!structureEditable || model.rows.length >= TABLE_EDITOR_MAX_ROWS} onClick={() => onAddRow(activeRow)}><IconLayoutRows size={15} /><IconArrowUp size={11} /></button>
            <button type="button" title={t('tableEditor.insertRowBelow')} disabled={!structureEditable || model.rows.length >= TABLE_EDITOR_MAX_ROWS} onClick={() => onAddRow(activeRow + 1)}><IconLayoutRows size={15} /><IconArrowDown size={11} /></button>
            <button type="button" title={t('tableEditor.removeRow')} disabled={!structureEditable || model.rows.length <= 1} onClick={() => onRemoveRow(activeRow)}><IconLayoutRows size={15} /><IconTrash size={11} /></button>
          </span>
          <span role="group" aria-label={t('tableEditor.columnActions')}>
            <button type="button" title={t('tableEditor.insertColumnLeft')} disabled={!structureEditable || model.columns >= TABLE_EDITOR_MAX_COLUMNS} onClick={() => onAddColumn(activeColumn)}><IconColumns3 size={15} /><IconArrowLeft size={11} /></button>
            <button type="button" title={t('tableEditor.insertColumnRight')} disabled={!structureEditable || model.columns >= TABLE_EDITOR_MAX_COLUMNS} onClick={() => onAddColumn(activeColumn + 1)}><IconColumns3 size={15} /><IconArrowRight size={11} /></button>
            <button type="button" title={t('tableEditor.removeColumn')} disabled={!structureEditable || model.columns <= 1} onClick={() => onRemoveColumn(activeColumn)}><IconColumns3 size={15} /><IconTrash size={11} /></button>
          </span>
          <span
            className="tableEditorCellActions"
            role="group"
            aria-label={t('tableEditor.cellActions')}
          >
            <button
              type="button"
              title={selectionCrossesHeader
                ? t('tableEditor.mergeHeaderBoundary')
                : t('tableEditor.mergeCells')}
              aria-label={selectionCrossesHeader
                ? t('tableEditor.mergeHeaderBoundary')
                : t('tableEditor.mergeCells')}
              disabled={!structureEditable || !mergeEnabled}
              onClick={() => {
                onMergeCells(selectionRange)
                focusCell({
                  row: selectionRange.startRow,
                  column: selectionRange.startColumn
                })
              }}
            >
              <IconArrowMerge size={16} />
              <span>{t('tableEditor.merge')}</span>
            </button>
            <button
              type="button"
              title={t('tableEditor.splitCell')}
              aria-label={t('tableEditor.splitCell')}
              disabled={!structureEditable || !activeSpan}
              onClick={() => {
                onSplitCell(activeRow, activeColumn)
                focusCell(activePosition)
              }}
            >
              <IconArrowsSplit size={16} />
              <span>{t('tableEditor.split')}</span>
            </button>
          </span>
        </span>
      </div>

      <div className="tableEditorCellEditor">
        <span className="tableEditorSelectionCoordinate">{activeCoordinate}</span>
        <select
          className="tableEditorCellMode"
          value={tableCellContentMode(model, activeRow, activeColumn)}
          aria-label={t('tableEditor.cellMode')}
          disabled={!editable}
          onChange={(event) => onCellModeChange(
            activeRow,
            activeColumn,
            event.currentTarget.value as TableCellContentMode
          )}
        >
          <option value="markup">{t('tableEditor.cellMode.markup')}</option>
          <option value="script">{t('tableEditor.cellMode.script')}</option>
          <option value="math">{t('tableEditor.cellMode.math')}</option>
        </select>
        <textarea
          rows={1}
          value={model.rows[activeRow][activeColumn]}
          aria-label={t('tableEditor.editCell', {
            cell: activeCoordinate
          })}
          spellCheck={false}
          disabled={!editable}
          onChange={(event) => onCellChange(
            activeRow,
            activeColumn,
            event.currentTarget.value
          )}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return
            event.preventDefault()
            cellRefs.current.get(cellKey(activePosition))?.focus()
          }}
        />
        <span className="tableEditorSelectionCount">
          {selectionCount > 1 ? (
            <span className="tableEditorSelectionRange">{selectionCoordinate}</span>
          ) : null}
          {t('tableEditor.selectedCells', { count: selectionCount })}
        </span>
      </div>

      <p
        className="tableEditorSelectionHint"
        data-issue={selectionCrossesHeader ? 'true' : undefined}
        role="status"
      >
        {selectionCrossesHeader
          ? t('tableEditor.mergeHeaderBoundary')
          : t('tableEditor.selectRangeHint')}
      </p>

      <div className="tableEditorGridViewport">
        <div
          ref={gridRef}
          className="tableEditorGrid"
          role="grid"
          aria-rowcount={model.rows.length}
          aria-colcount={model.columns}
          style={{
            gridTemplateColumns: `2.25rem repeat(${model.columns}, minmax(7.5rem, 1fr))`,
            gridTemplateRows: `1.85rem repeat(${model.rows.length}, minmax(2.8rem, auto))`
          }}
        >
          <button
            className="tableEditorGridCorner"
            type="button"
            aria-label={t('tableEditor.selectAllCells')}
            data-selected={selectionCount === model.rows.length * model.columns
              ? 'true'
              : undefined}
            style={{ gridColumn: 1, gridRow: 1 }}
            onClick={() => selectRange(
              { row: model.rows.length - 1, column: model.columns - 1 },
              { row: 0, column: 0 }
            )}
          />
          {Array.from({ length: model.columns }, (_, column) => (
            <button
              key={`column:${column}`}
              className="tableEditorColumnHeader"
              type="button"
              aria-label={t('tableEditor.selectColumn', {
                column: spreadsheetColumnLabel(column)
              })}
              data-selected={
                column >= selectionRange.startColumn &&
                column <= selectionRange.endColumn
                  ? 'true'
                  : undefined
              }
              style={{ gridColumn: column + 2, gridRow: 1 }}
              onClick={(event) => {
                const anchorColumn = event.shiftKey
                  ? resolvedSelectionAnchor.column
                  : column
                selectRange(
                  { row: model.rows.length - 1, column: anchorColumn },
                  { row: 0, column }
                )
              }}
            >
              {spreadsheetColumnLabel(column)}
            </button>
          ))}
          {model.rows.map((_, row) => (
            <button
              key={`row:${row}`}
              className="tableEditorRowHeader"
              type="button"
              aria-label={t('tableEditor.selectRow', { row: row + 1 })}
              data-selected={
                row >= selectionRange.startRow && row <= selectionRange.endRow
                  ? 'true'
                  : undefined
              }
              style={{ gridColumn: 1, gridRow: row + 2 }}
              onClick={(event) => {
                const anchorRow = event.shiftKey ? resolvedSelectionAnchor.row : row
                selectRange(
                  { row: anchorRow, column: model.columns - 1 },
                  { row, column: 0 }
                )
              }}
            >
              {row + 1}
            </button>
          ))}
          {model.rows.flatMap((row, rowIndex) => row.flatMap((cell, columnIndex) => {
            const span = findTableCellSpan(model, rowIndex, columnIndex)
            if (span && (span.row !== rowIndex || span.column !== columnIndex)) return []
            const rowspan = span?.rowspan ?? 1
            const colspan = span?.colspan ?? 1
            const position = { row: rowIndex, column: columnIndex }
            const key = cellKey(position)
            return [(
              <textarea
                key={key}
                ref={(node) => {
                  if (node) {
                    cellRefs.current.set(key, node)
                    cellPositions.current.set(node, position)
                  } else {
                    cellRefs.current.delete(key)
                  }
                }}
                aria-label={t('tableEditor.cell', {
                  row: rowIndex + 1,
                  column: columnIndex + 1
                })}
                data-header={rowIndex < model.headerRows ? 'true' : undefined}
                data-merged={span ? 'true' : undefined}
                data-content-mode={tableCellContentMode(model, rowIndex, columnIndex)}
                data-selected={isTableCellInRange(
                  selectionRange,
                  rowIndex,
                  columnIndex
                ) ? 'true' : undefined}
                value={cell}
                rows={1}
                spellCheck={false}
                disabled={!editable}
                style={{
                  gridColumn: `${columnIndex + 2} / span ${colspan}`,
                  gridRow: `${rowIndex + 2} / span ${rowspan}`
                }}
                data-active={
                  rowIndex === activeRow && columnIndex === activeColumn
                    ? 'true'
                    : undefined
                }
                data-editing={editingCell === key ? 'true' : undefined}
                onPointerDown={(event) => {
                  if (event.button !== 0) return
                  setContextMenu(null)
                  completedDragSelection.current = false
                  if (event.shiftKey) {
                    event.preventDefault()
                    focusCell(position, { extend: true })
                    return
                  }
                  dragSelection.current = {
                    pointerId: event.pointerId,
                    anchor: position,
                    focus: position,
                    moved: false
                  }
                  if (editingCell === key) return
                  event.preventDefault()
                  setSelectionAnchor(position)
                  setActiveCell(position)
                  setEditingCell(null)
                  preserveSelectionAnchorOnFocus.current = true
                  event.currentTarget.focus({ preventScroll: true })
                  preserveSelectionAnchorOnFocus.current = false
                }}
                onClick={(event) => {
                  if (event.shiftKey) return
                  if (completedDragSelection.current) {
                    completedDragSelection.current = false
                    return
                  }
                  event.currentTarget.select()
                }}
                onDoubleClick={(event) => {
                  setEditingCell(key)
                  const end = event.currentTarget.value.length
                  event.currentTarget.setSelectionRange(end, end)
                }}
                onFocus={(event) => {
                  if (!preserveSelectionAnchorOnFocus.current) {
                    setSelectionAnchor(position)
                    setEditingCell(null)
                  }
                  setActiveCell(position)
                  if (!preserveSelectionAnchorOnFocus.current) event.currentTarget.select()
                }}
                onBeforeInput={() => {
                  setSelectionAnchor(position)
                  setActiveCell(position)
                  setEditingCell(key)
                }}
                onCompositionStart={() => {
                  setSelectionAnchor(position)
                  setActiveCell(position)
                  setEditingCell(key)
                }}
                onChange={(event) => onCellChange(
                  rowIndex,
                  columnIndex,
                  event.currentTarget.value
                )}
                onKeyDown={(event) => handleCellKeyDown(event, position)}
                onCopy={(event) => handleClipboardCopy(event, position)}
                onCut={(event) => {
                  if (!handleClipboardCopy(event, position)) return
                  onClearCells(selectionRange)
                }}
                onPaste={(event) => handleClipboardPaste(event, position)}
                onContextMenu={(event) => handleCellContextMenu(event, position)}
              />
            )]
          }))}
        </div>
      </div>

      {contextMenu ? (
        <TableGridContextMenu
          state={contextMenu}
          editable={editable}
          structureEditable={structureEditable}
          canMerge={mergeEnabled}
          canSplit={Boolean(activeSpan)}
          canRemoveRow={model.rows.length > 1}
          canRemoveColumn={model.columns > 1}
          canAddRow={model.rows.length < TABLE_EDITOR_MAX_ROWS}
          canAddColumn={model.columns < TABLE_EDITOR_MAX_COLUMNS}
          canFillDown={canFillTableCells(model, selectionRange, 'down')}
          canFillRight={canFillTableCells(model, selectionRange, 'right')}
          onClose={() => closeContextMenu(true)}
          onCopy={() => {
            const value = copySelection()
            void writeClipboardText(value)
            closeContextMenu(true)
          }}
          onCut={() => {
            const value = copySelection()
            void writeClipboardText(value).then((copied) => {
              if (copied) onClearCells(selectionRange)
            })
            closeContextMenu(true)
          }}
          onClear={() => runContextAction(() => onClearCells(selectionRange))}
          onFillDown={() => runContextAction(() => onFillCells(selectionRange, 'down'))}
          onFillRight={() => runContextAction(() => onFillCells(selectionRange, 'right'))}
          onMerge={() => runContextAction(() => onMergeCells(selectionRange))}
          onSplit={() => runContextAction(() => onSplitCell(activeRow, activeColumn))}
          onAddRow={() => runContextAction(() => onAddRow(activeRow))}
          onRemoveRow={() => runContextAction(() => onRemoveRow(activeRow))}
          onAddColumn={() => runContextAction(() => onAddColumn(activeColumn))}
          onRemoveColumn={() => runContextAction(() => onRemoveColumn(activeColumn))}
        />
      ) : null}
    </div>
  )
}

function keyboardMoveDirection(
  event: KeyboardEvent<HTMLTextAreaElement>
): SpreadsheetMoveDirection | null {
  const primary = (event.metaKey || event.ctrlKey) && !event.altKey
  if (event.key === 'ArrowUp') return 'up'
  if (event.key === 'ArrowDown') return 'down'
  if (event.key === 'ArrowLeft') return 'left'
  if (event.key === 'ArrowRight') return 'right'
  if (event.key === 'Home') return primary ? 'first' : 'home'
  if (event.key === 'End') return primary ? 'last' : 'end'
  return null
}

function hasSelectedCellText(
  input: HTMLTextAreaElement,
  editingCell: string | null,
  position: TableCellPosition
): boolean {
  return editingCell === cellKey(position) &&
    input.selectionStart !== input.selectionEnd
}

function cellKey(position: TableCellPosition): string {
  return `${position.row}:${position.column}`
}

function sameTableCell(
  left: TableCellPosition,
  right: TableCellPosition
): boolean {
  return left.row === right.row && left.column === right.column
}

async function writeClipboardText(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value)
      return true
    }
  } catch {
    // Fall through to the synchronous browser copy path.
  }
  const input = document.createElement('textarea')
  input.value = value
  input.style.position = 'fixed'
  input.style.opacity = '0'
  document.body.append(input)
  input.select()
  const copied = document.execCommand?.('copy') ?? false
  input.remove()
  return copied
}
