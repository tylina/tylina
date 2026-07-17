import { useCallback, useEffect, useState } from 'react'
import type { Dispatch, RefObject, SetStateAction } from 'react'
import type { TableEditorInspection, TableEditorModel, TablePreset } from '@tylina/document-intelligence'

import type { TylinaApi } from '../../../shared/document-intelligence'
import type { EditorToolsApi } from '../../../shared/editor-tools'
import type { EditorState } from '../editor/state'
import { applySelectedSourceRange } from '../editor/state'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import { useSourceToolTransaction } from '../editor-tools/use-source-tool-transaction'
import {
  insertTableColumn,
  insertTableRow,
  pasteTableCells,
  removeTableColumn,
  removeTableRow
} from './model'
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
  restorePrefixFocus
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
  restorePrefixFocus(): void
}) {
  const selectedTableInspection = useSelectedTableInspection({
    documentIntelligence,
    editorState,
    editorStateRef,
    sourceRepository
  })
  const [model, setModel] = useState<TableEditorModel>(createDefaultTableModel)
  const [inspectionState, setInspectionState] = useState<TableInspectionState>({ stage: 'idle' })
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
    restorePrefixFocus
  })

  const open = useCallback((): void => {
    setModel(createDefaultTableModel())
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
    setModel(createDefaultTableModel())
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
      setModel(inspection.model)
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
    setModel((current) => ({
      ...current,
      rows: current.rows.map((cells, rowIndex) =>
        rowIndex === row
          ? cells.map((cell, columnIndex) => columnIndex === column ? value : cell)
          : cells
      )
    }))
  }, [])

  const addRow = useCallback((index?: number): void => {
    setModel((current) => insertTableRow(current, index ?? current.rows.length))
  }, [])

  const removeRow = useCallback((index?: number): void => {
    setModel((current) => removeTableRow(current, index ?? current.rows.length - 1))
  }, [])

  const addColumn = useCallback((index?: number): void => {
    setModel((current) => insertTableColumn(current, index ?? current.columns))
  }, [])

  const removeColumn = useCallback((index?: number): void => {
    setModel((current) => removeTableColumn(current, index ?? current.columns - 1))
  }, [])

  const pasteCells = useCallback((row: number, column: number, value: string): void => {
    setModel((current) => pasteTableCells(current, row, column, value))
  }, [])

  const setHeader = useCallback((enabled: boolean): void => {
    setModel((current) => ({
      ...current,
      headerRows: enabled ? 1 : 0,
      preset: !enabled && current.preset === 'header' ? 'plain' : current.preset
    }))
  }, [])

  const setPreset = useCallback((preset: TablePreset): void => {
    setModel((current) => ({
      ...current,
      preset,
      headerRows: preset === 'header' || preset === 'threeLine'
        ? Math.max(1, current.headerRows)
        : current.headerRows
    }))
  }, [])

  const setFigure = useCallback((figure: boolean): void => {
    setModel((current) => ({
      ...current,
      figure,
      caption: figure && !current.caption ? 'Table caption' : current.caption
    }))
  }, [])

  const setCaption = useCallback((caption: string): void => {
    setModel((current) => ({ ...current, caption }))
  }, [])

  return {
    ...transaction,
    model,
    inspectionState,
    selectedTableInspection,
    open,
    openSelectedTable,
    updateCell,
    addRow,
    removeRow,
    addColumn,
    removeColumn,
    pasteCells,
    setHeader,
    setPreset,
    setFigure,
    setCaption
  }
}
