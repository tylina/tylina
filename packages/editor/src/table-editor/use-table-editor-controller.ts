import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import type { Dispatch, RefObject, SetStateAction } from 'react'
import type {
  TableCellContentMode,
  TableEditorInspection,
  TableEditorModel,
  TablePreset
} from '@tylina/document-intelligence'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import type { EditorToolsApi } from '@tylina/editor-host/editor-tools'
import type { EditorState } from '../editor/state'
import { applySelectedSourceRange } from '../editor/state'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import { useSourceToolTransaction } from '../editor-tools/use-source-tool-transaction'
import {
  clearTableCells,
  fillTableCells,
  insertTableColumn,
  insertTableRow,
  mergeTableCells,
  pasteTableCells,
  removeTableColumn,
  removeTableRow,
  setTableHeaderRows,
  splitTableCell,
  type TableCellRange,
  type TableFillDirection
} from './model'
import {
  createTableEditorHistory,
  reduceTableEditorHistory
} from './history'
import { useSelectedTableInspection } from './use-selected-table-inspection'

const PREVIEW_DELAY_MS = 180

export type TableInspectionState =
  | { stage: 'idle' | 'loading' }
  | { stage: 'ready'; inspection: TableEditorInspection }
  | { stage: 'error'; detail: string }

export function createDefaultTableModel(): TableEditorModel {
  return {
    columns: 3,
    rows: [
      ['Column 1', 'Column 2', 'Column 3'],
      ['', '', ''],
      ['', '', '']
    ],
    cellModes: [
      ['markup', 'markup', 'markup'],
      ['markup', 'markup', 'markup'],
      ['markup', 'markup', 'markup']
    ],
    spans: [],
    headerRows: 1,
    preset: 'header',
    figure: false,
    caption: 'Table caption'
  }
}

export function useTableEditorController({
  showApi,
  documentIntelligence,
  editorState,
  hasActiveSourceLens,
  editorStateRef,
  setEditorState,
  sourceRepository,
  restorePreambleFocus,
  selectionInspectionSuspended = false
}: {
  showApi: Pick<EditorToolsApi, 'onShowTableEditor'> | undefined
  documentIntelligence: Pick<
    TylinaApi['documentIntelligence'],
    | 'inspectTable'
    | 'prepareTableEdit'
    | 'compileToSvgPages'
    | 'renderedSelectionBoxesForSourceRange'
  > | undefined
  editorState: EditorState
  hasActiveSourceLens: boolean
  editorStateRef: RefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  sourceRepository(): MonacoWorkspaceSourceRepository
  restorePreambleFocus(): void
  selectionInspectionSuspended?: boolean
}) {
  const selectedTableInspection = useSelectedTableInspection({
    documentIntelligence,
    editorState,
    editorStateRef,
    setEditorState,
    sourceRepository,
    selectionInspectionSuspended
  })
  const [history, dispatchHistory] = useReducer(
    reduceTableEditorHistory,
    undefined,
    () => createTableEditorHistory(createDefaultTableModel())
  )
  const model = history.present
  const compositionActiveRef = useRef(false)
  const [inspectionState, setInspectionState] = useState<TableInspectionState>({ stage: 'idle' })
  const structureEditable = inspectionState.stage === 'ready' &&
    inspectionState.inspection.structureEditable
  const [openGeneration, setOpenGeneration] = useState(0)
  const transaction = useSourceToolTransaction({
    owner: 'table-editor',
    commandCode: 'tylina.table.edit',
    historyLabel: 'Edit table',
    documentIntelligence,
    hasActiveSourceLens,
    editorStateRef,
    setEditorState,
    sourceRepository,
    restorePreambleFocus
  })

  const open = useCallback((): void => {
    compositionActiveRef.current = false
    dispatchHistory({ type: 'reset', model: createDefaultTableModel() })
    setInspectionState({ stage: 'loading' })
    setOpenGeneration((generation) => generation + 1)
    transaction.open()
  }, [transaction.open])

  const openSelectedTable = useCallback((): void => {
    const range = selectedTableInspection?.range
    if (!range) {
      open()
      return
    }
    setEditorState((current) => applySelectedSourceRange(current, range))
    compositionActiveRef.current = false
    dispatchHistory({ type: 'reset', model: createDefaultTableModel() })
    setInspectionState({ stage: 'loading' })
    setOpenGeneration((generation) => generation + 1)
    transaction.open({ documentRange: range })
  }, [open, selectedTableInspection, setEditorState, transaction.open])

  useEffect(() => showApi?.onShowTableEditor(open), [open, showApi])

  useEffect(() => {
    if (!transaction.isOpen || inspectionState.stage !== 'loading') return
    let disposed = false
    void transaction.inspect(async ({ workspace, session }) => {
      if (!documentIntelligence) throw new Error('Tinymist is not ready')
      return documentIntelligence.inspectTable({
        workspace,
        filePath: session.target.filePath,
        startOffset: session.target.startOffset,
        endOffset: session.target.endOffset
      })
    }).then((inspection) => {
      if (disposed) return
      dispatchHistory({ type: 'reset', model: inspection.model })
      setInspectionState({ stage: 'ready', inspection })
    }).catch((error) => {
      if (disposed) return
      setInspectionState({
        stage: 'error',
        detail: error instanceof Error ? error.message : String(error)
      })
    })
    return () => { disposed = true }
  }, [
    documentIntelligence,
    inspectionState.stage,
    openGeneration,
    transaction.inspect,
    transaction.isOpen
  ])

  useEffect(() => {
    if (
      !transaction.isOpen ||
      inspectionState.stage !== 'ready' ||
      !inspectionState.inspection.editable
    ) return
    transaction.clearPreview()
    const timer = window.setTimeout(() => {
      void transaction.preview(({ workspace, session }) => {
        if (!documentIntelligence) return Promise.reject(new Error('Tinymist is not ready'))
        return documentIntelligence.prepareTableEdit({
          workspace,
          filePath: session.target.filePath,
          startOffset: session.target.startOffset,
          endOffset: session.target.endOffset,
          model
        })
      })
    }, PREVIEW_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [
    documentIntelligence,
    inspectionState,
    model,
    transaction.clearPreview,
    transaction.isOpen,
    transaction.preview
  ])

  const updateCell = useCallback((row: number, column: number, value: string): void => {
    dispatchHistory({
      type: 'edit',
      groupKey: `cell:${row}:${column}`,
      timestamp: Date.now(),
      update: (current) => {
        const cellSourceOrigins = current.cellSourceOrigins?.map((origins) => [...origins])
        if (cellSourceOrigins?.[row]) cellSourceOrigins[row][column] = null
        return {
          ...current,
          rows: current.rows.map((cells, rowIndex) =>
            rowIndex === row
              ? cells.map((cell, columnIndex) => columnIndex === column ? value : cell)
              : cells
          ),
          ...(cellSourceOrigins ? { cellSourceOrigins } : {})
        }
      }
    })
  }, [])

  const updateCellMode = useCallback((
    row: number,
    column: number,
    mode: TableCellContentMode
  ): void => {
    dispatchHistory({
      type: 'edit',
      timestamp: Date.now(),
      update: (current) => {
        const cellModes = current.rows.map((cells, rowIndex) =>
          cells.map((_, columnIndex) => current.cellModes?.[rowIndex]?.[columnIndex] ?? 'markup')
        )
        const cellSourceOrigins = current.cellSourceOrigins?.map((origins) => [...origins])
        cellModes[row][column] = mode
        if (cellSourceOrigins?.[row]) cellSourceOrigins[row][column] = null
        return {
          ...current,
          cellModes,
          ...(cellSourceOrigins ? { cellSourceOrigins } : {})
        }
      }
    })
  }, [])

  const addRow = useCallback((index?: number): void => {
    dispatchHistory({
      type: 'edit',
      timestamp: Date.now(),
      update: (current) => insertTableRow(current, index ?? current.rows.length)
    })
  }, [])

  const removeRow = useCallback((index?: number): void => {
    dispatchHistory({
      type: 'edit',
      timestamp: Date.now(),
      update: (current) => removeTableRow(current, index ?? current.rows.length - 1)
    })
  }, [])

  const addColumn = useCallback((index?: number): void => {
    dispatchHistory({
      type: 'edit',
      timestamp: Date.now(),
      update: (current) => insertTableColumn(current, index ?? current.columns)
    })
  }, [])

  const removeColumn = useCallback((index?: number): void => {
    dispatchHistory({
      type: 'edit',
      timestamp: Date.now(),
      update: (current) => removeTableColumn(current, index ?? current.columns - 1)
    })
  }, [])

  const pasteCells = useCallback((
    row: number,
    column: number,
    value: string,
    range?: TableCellRange
  ): void => {
    dispatchHistory({
      type: 'edit',
      timestamp: Date.now(),
      update: (current) => pasteTableCells(
        current,
        row,
        column,
        value,
        range,
        structureEditable
      )
    })
  }, [structureEditable])

  const clearCells = useCallback((range: TableCellRange): void => {
    dispatchHistory({
      type: 'edit',
      timestamp: Date.now(),
      update: (current) => clearTableCells(current, range)
    })
  }, [])

  const fillCells = useCallback((
    range: TableCellRange,
    direction: TableFillDirection
  ): void => {
    dispatchHistory({
      type: 'edit',
      timestamp: Date.now(),
      update: (current) => fillTableCells(current, range, direction)
    })
  }, [])

  const mergeCells = useCallback((range: TableCellRange): void => {
    dispatchHistory({
      type: 'edit',
      timestamp: Date.now(),
      update: (current) => mergeTableCells(current, range)
    })
  }, [])

  const splitCell = useCallback((row: number, column: number): void => {
    dispatchHistory({
      type: 'edit',
      timestamp: Date.now(),
      update: (current) => splitTableCell(current, row, column)
    })
  }, [])

  const setHeader = useCallback((enabled: boolean): void => {
    dispatchHistory({
      type: 'edit',
      timestamp: Date.now(),
      update: (current) => setTableHeaderRows({
        ...current,
        preset: !enabled && current.preset === 'header' ? 'plain' : current.preset
      }, enabled ? 1 : 0)
    })
  }, [])

  const setPreset = useCallback((preset: TablePreset): void => {
    dispatchHistory({
      type: 'edit',
      timestamp: Date.now(),
      update: (current) => setTableHeaderRows(
        { ...current, preset },
        preset === 'header' || preset === 'threeLine'
          ? Math.max(1, current.headerRows)
          : current.headerRows
      )
    })
  }, [])

  const setFigure = useCallback((figure: boolean): void => {
    dispatchHistory({
      type: 'edit',
      timestamp: Date.now(),
      update: (current) => ({
        ...current,
        figure,
        caption: figure && !current.caption ? 'Table caption' : current.caption
      })
    })
  }, [])

  const setCaption = useCallback((caption: string): void => {
    dispatchHistory({
      type: 'edit',
      groupKey: 'caption',
      timestamp: Date.now(),
      update: (current) => ({ ...current, caption })
    })
  }, [])

  const undo = useCallback((): void => {
    if (compositionActiveRef.current) return
    dispatchHistory({ type: 'undo' })
  }, [])

  const redo = useCallback((): void => {
    if (compositionActiveRef.current) return
    dispatchHistory({ type: 'redo' })
  }, [])

  const setCompositionActive = useCallback((active: boolean): void => {
    compositionActiveRef.current = active
  }, [])

  return {
    ...transaction,
    model,
    inspectionState,
    selectedTableInspection,
    open,
    openSelectedTable,
    updateCell,
    updateCellMode,
    addRow,
    removeRow,
    addColumn,
    removeColumn,
    pasteCells,
    clearCells,
    fillCells,
    mergeCells,
    splitCell,
    setHeader,
    setPreset,
    setFigure,
    setCaption,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    undo,
    redo,
    setCompositionActive
  }
}
