import { useEffect, useRef, useState, type JSX } from 'react'
import {
  TABLE_EDITOR_ISSUE_CODES,
  type TableEditorIssueCode,
  type TableEditorModel,
  type TablePreset
} from '@tylina/document-intelligence'
import {
  IconArrowDown,
  IconArrowLeft,
  IconArrowMerge,
  IconArrowRight,
  IconArrowUp,
  IconArrowsSplit,
  IconCheck,
  IconColumns3,
  IconLayoutRows,
  IconTable,
  IconTrash,
  IconX
} from '@tabler/icons-react'

import { useI18n } from '../app/locale'
import type { SourceToolIssue, SourceToolState } from '../editor-tools/use-source-tool-transaction'
import {
  BlankDocumentOption,
  EditorToolResultTabs
} from '../editor-tools/preview-controls'
import type { TableInspectionState } from './use-table-editor-controller'
import {
  canMergeTableCells,
  createTableCellRange,
  findTableCellSpan,
  isTableCellInRange,
  type TableCellRange
} from './model'

const PRESETS: TablePreset[] = ['plain', 'header', 'threeLine', 'striped']

export function TableEditorModal({
  isOpen,
  model,
  inspectionState,
  state,
  previewOnBlankDocument,
  canUndo,
  canRedo,
  onCellChange,
  onAddRow,
  onRemoveRow,
  onAddColumn,
  onRemoveColumn,
  onHeaderChange,
  onPresetChange,
  onFigureChange,
  onCaptionChange,
  onPasteCells,
  onMergeCells,
  onSplitCell,
  onUndo,
  onRedo,
  onCompositionChange,
  onPreviewOnBlankDocumentChange,
  onClose,
  onInsert
}: {
  isOpen: boolean
  model: TableEditorModel
  inspectionState: TableInspectionState
  state: SourceToolState
  previewOnBlankDocument: boolean
  canUndo: boolean
  canRedo: boolean
  onCellChange(row: number, column: number, value: string): void
  onAddRow(index?: number): void
  onRemoveRow(index?: number): void
  onAddColumn(index?: number): void
  onRemoveColumn(index?: number): void
  onHeaderChange(enabled: boolean): void
  onPresetChange(preset: TablePreset): void
  onFigureChange(enabled: boolean): void
  onCaptionChange(caption: string): void
  onPasteCells(row: number, column: number, value: string): void
  onMergeCells(range: TableCellRange): void
  onSplitCell(row: number, column: number): void
  onUndo(): void
  onRedo(): void
  onCompositionChange(active: boolean): void
  onPreviewOnBlankDocumentChange(value: boolean): void
  onClose(): void
  onInsert(): void
}): JSX.Element | null {
  const { t } = useI18n()
  const [resultView, setResultView] = useState<'preview' | 'source'>('preview')
  const [activeCell, setActiveCell] = useState({ row: 0, column: 0 })
  const [selectionAnchor, setSelectionAnchor] = useState({ row: 0, column: 0 })
  const preserveSelectionAnchorOnFocus = useRef(false)
  const pendingShiftSelectionAnchor = useRef<{
    row: number
    column: number
  } | null>(null)
  const dragSelection = useRef<{
    pointerId: number
    anchor: { row: number; column: number }
  } | null>(null)
  useEffect(() => {
    if (isOpen) {
      setResultView('preview')
      setActiveCell({ row: 0, column: 0 })
      setSelectionAnchor({ row: 0, column: 0 })
    }
  }, [isOpen])
  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.isComposing) return
      const primaryModifier = (event.metaKey || event.ctrlKey) && !event.altKey
      const key = event.key.toLowerCase()
      const undoRequested = primaryModifier && !event.shiftKey && key === 'z'
      const redoRequested = primaryModifier && (
        (event.shiftKey && key === 'z') ||
        (!event.shiftKey && key === 'y')
      )
      if (undoRequested || redoRequested) {
        event.preventDefault()
        event.stopPropagation()
        if (undoRequested && canUndo) onUndo()
        if (redoRequested && canRedo) onRedo()
        return
      }
      if (event.key === 'Escape' && state.stage !== 'inserting') onClose()
    }
    window.addEventListener('keydown', handleKeyDown, true)
    const finishDragSelection = (): void => {
      dragSelection.current = null
    }
    window.addEventListener('pointerup', finishDragSelection, true)
    window.addEventListener('pointercancel', finishDragSelection, true)
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true)
      window.removeEventListener('pointerup', finishDragSelection, true)
      window.removeEventListener('pointercancel', finishDragSelection, true)
    }
  }, [canRedo, canUndo, isOpen, onClose, onRedo, onUndo, state.stage])

  if (!isOpen) return null
  const existing = inspectionState.stage === 'ready' && inspectionState.inspection.existing
  const inspectionIssue = inspectionState.stage === 'ready'
    ? inspectionState.inspection.issue ?? null
    : inspectionState.stage === 'error' ? inspectionState.detail : null
  const editable = inspectionState.stage === 'ready' && inspectionState.inspection.editable
  const captionEditable = inspectionState.stage === 'ready' &&
    inspectionState.inspection.captionEditable
  const existingFigure = existing && inspectionState.stage === 'ready' &&
    inspectionState.inspection.model.figure
  const activeRow = Math.min(activeCell.row, model.rows.length - 1)
  const activeColumn = Math.min(activeCell.column, model.columns - 1)
  const selectionRange = createTableCellRange(
    model,
    selectionAnchor,
    { row: activeRow, column: activeColumn }
  )
  const activeSpan = findTableCellSpan(model, activeRow, activeColumn)
  const mergeEnabled = canMergeTableCells(model, selectionRange)
  const selectionCrossesHeader =
    selectionRange.startRow < model.headerRows &&
    selectionRange.endRow >= model.headerRows

  return (
    <div className="editorToolOverlay tableEditorOverlay" role="presentation">
      <section
        className="editorToolWindow tableEditorTool"
        role="dialog"
        aria-modal="true"
        aria-labelledby="table-editor-title"
        onCompositionStartCapture={() => onCompositionChange(true)}
        onCompositionEndCapture={() => onCompositionChange(false)}
      >
        <header className="editorToolHeader">
          <span><IconTable size={19} stroke={1.7} aria-hidden="true" /></span>
          <div>
            <h2 id="table-editor-title">{t('tableEditor.title')}</h2>
            <p>{existing ? t('tableEditor.editSubtitle') : t('tableEditor.insertSubtitle')}</p>
          </div>
          <button type="button" aria-label={`${t('common.close')} ${t('tableEditor.title')}`} disabled={state.stage === 'inserting'} onClick={onClose}>
            <IconX size={17} stroke={1.8} />
          </button>
        </header>

        <div className="tableEditorBody">
          <section className="tableEditorDesignPane">
            <div className="tableEditorPresetList" role="group" aria-label={t('tableEditor.styles')}>
              {PRESETS.map((preset) => (
                <button key={preset} type="button" data-active={model.preset === preset ? 'true' : undefined} aria-pressed={model.preset === preset} onClick={() => onPresetChange(preset)} disabled={!editable}>
                  <span className={`tablePresetSwatch is-${preset}`} aria-hidden="true"><i /><i /><i /><i /><i /><i /></span>
                  {t(`tableEditor.preset.${preset}`)}
                </button>
              ))}
            </div>

            <div className="tableEditorFigureOptions">
              <label>
                <input
                  type="checkbox"
                  checked={model.figure}
                  disabled={!editable || existingFigure}
                  onChange={(event) => onFigureChange(event.currentTarget.checked)}
                />
                {t('tableEditor.figureCaption')}
              </label>
              {model.figure ? (
                <label className="tableEditorCaptionField">
                  <span>{t('tableEditor.caption')}</span>
                  <textarea
                    rows={2}
                    value={model.caption}
                    spellCheck={false}
                    disabled={!editable || !captionEditable}
                    onChange={(event) => onCaptionChange(event.currentTarget.value)}
                  />
                </label>
              ) : null}
              {model.figure && !captionEditable ? (
                <p>{t('tableEditor.captionUnavailable')}</p>
              ) : null}
            </div>

            <div className="tableEditorGridToolbar">
              <label>
                <input type="checkbox" checked={model.headerRows > 0} disabled={!editable} onChange={(event) => onHeaderChange(event.currentTarget.checked)} />
                {t('tableEditor.headerRow')}
              </label>
              <span className="tableEditorGridActions">
                <span role="group" aria-label={t('tableEditor.rowActions')}>
                  <button type="button" title={t('tableEditor.insertRowAbove')} disabled={!editable || model.rows.length >= 200} onClick={() => onAddRow(activeRow)}><IconLayoutRows size={15} /><IconArrowUp size={11} /></button>
                  <button type="button" title={t('tableEditor.insertRowBelow')} disabled={!editable || model.rows.length >= 200} onClick={() => onAddRow(activeRow + 1)}><IconLayoutRows size={15} /><IconArrowDown size={11} /></button>
                  <button type="button" title={t('tableEditor.removeRow')} disabled={!editable || model.rows.length <= 1} onClick={() => onRemoveRow(activeRow)}><IconLayoutRows size={15} /><IconTrash size={11} /></button>
                </span>
                <span role="group" aria-label={t('tableEditor.columnActions')}>
                  <button type="button" title={t('tableEditor.insertColumnLeft')} disabled={!editable || model.columns >= 24} onClick={() => onAddColumn(activeColumn)}><IconColumns3 size={15} /><IconArrowLeft size={11} /></button>
                  <button type="button" title={t('tableEditor.insertColumnRight')} disabled={!editable || model.columns >= 24} onClick={() => onAddColumn(activeColumn + 1)}><IconColumns3 size={15} /><IconArrowRight size={11} /></button>
                  <button type="button" title={t('tableEditor.removeColumn')} disabled={!editable || model.columns <= 1} onClick={() => onRemoveColumn(activeColumn)}><IconColumns3 size={15} /><IconTrash size={11} /></button>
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
                    disabled={!editable || !mergeEnabled}
                    onClick={() => {
                      onMergeCells(selectionRange)
                      const position = {
                        row: selectionRange.startRow,
                        column: selectionRange.startColumn
                      }
                      setSelectionAnchor(position)
                      setActiveCell(position)
                    }}
                  >
                    <IconArrowMerge size={16} />
                    <span>{t('tableEditor.merge')}</span>
                  </button>
                  <button
                    type="button"
                    title={t('tableEditor.splitCell')}
                    aria-label={t('tableEditor.splitCell')}
                    disabled={!editable || !activeSpan}
                    onClick={() => {
                      onSplitCell(activeRow, activeColumn)
                      setSelectionAnchor({ row: activeRow, column: activeColumn })
                    }}
                  >
                    <IconArrowsSplit size={16} />
                    <span>{t('tableEditor.split')}</span>
                  </button>
                </span>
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

            <div className="tableEditorGrid" style={{ gridTemplateColumns: `repeat(${model.columns}, minmax(7.5rem, 1fr))` }}>
              {model.rows.flatMap((row, rowIndex) => row.flatMap((cell, columnIndex) => {
                const span = findTableCellSpan(model, rowIndex, columnIndex)
                if (span && (span.row !== rowIndex || span.column !== columnIndex)) return []
                const rowspan = span?.rowspan ?? 1
                const colspan = span?.colspan ?? 1
                const position = { row: rowIndex, column: columnIndex }
                return [(
                  <textarea
                    key={`${rowIndex}:${columnIndex}`}
                    aria-label={t('tableEditor.cell', {
                      row: rowIndex + 1,
                      column: columnIndex + 1
                    })}
                    data-header={rowIndex < model.headerRows ? 'true' : undefined}
                    data-merged={span ? 'true' : undefined}
                    data-selected={isTableCellInRange(
                      selectionRange,
                      rowIndex,
                      columnIndex
                    ) ? 'true' : undefined}
                    value={cell}
                    rows={2}
                    spellCheck={false}
                    disabled={!editable}
                    style={{
                      gridColumn: `${columnIndex + 1} / span ${colspan}`,
                      gridRow: `${rowIndex + 1} / span ${rowspan}`
                    }}
                    data-active={rowIndex === activeRow && columnIndex === activeColumn
                      ? 'true'
                      : undefined}
                    onPointerDown={(event) => {
                      if (event.button !== 0) return
                      dragSelection.current = {
                        pointerId: event.pointerId,
                        anchor: event.shiftKey ? selectionAnchor : position
                      }
                      if (event.shiftKey) {
                        pendingShiftSelectionAnchor.current = selectionAnchor
                        event.preventDefault()
                        preserveSelectionAnchorOnFocus.current = true
                        setActiveCell(position)
                        event.currentTarget.focus()
                        queueMicrotask(() => {
                          preserveSelectionAnchorOnFocus.current = false
                        })
                        return
                      }
                      pendingShiftSelectionAnchor.current = null
                      preserveSelectionAnchorOnFocus.current = false
                      setSelectionAnchor(position)
                      setActiveCell(position)
                    }}
                    onPointerEnter={(event) => {
                      const drag = dragSelection.current
                      if (
                        !drag ||
                        drag.pointerId !== event.pointerId ||
                        (event.buttons & 1) === 0
                      ) {
                        return
                      }
                      event.preventDefault()
                      setSelectionAnchor(drag.anchor)
                      setActiveCell(position)
                    }}
                    onClick={(event) => {
                      if (!event.shiftKey) return
                      const anchor = pendingShiftSelectionAnchor.current
                      if (anchor) setSelectionAnchor(anchor)
                      setActiveCell(position)
                      pendingShiftSelectionAnchor.current = null
                    }}
                    onFocus={() => {
                      if (!preserveSelectionAnchorOnFocus.current) {
                        setSelectionAnchor(position)
                      }
                      preserveSelectionAnchorOnFocus.current = false
                      setActiveCell(position)
                    }}
                    onChange={(event) => onCellChange(
                      rowIndex,
                      columnIndex,
                      event.currentTarget.value
                    )}
                    onPaste={(event) => {
                      const value = event.clipboardData.getData('text/plain')
                      if (!value.includes('\t') &&
                        !value.includes('\n') &&
                        !value.includes('\r')) {
                        return
                      }
                      event.preventDefault()
                      onPasteCells(rowIndex, columnIndex, value)
                    }}
                  />
                )]
              }))}
            </div>
          </section>

          <aside className="tableEditorPreviewPane editorToolResultPane">
            <EditorToolResultTabs
              value={resultView}
              onChange={setResultView}
              actions={(
                <BlankDocumentOption
                  checked={previewOnBlankDocument}
                  onChange={onPreviewOnBlankDocumentChange}
                />
              )}
            />
            {resultView === 'preview' ? (
              <TablePreview state={state} loading={inspectionState.stage === 'loading'} />
            ) : (
              <pre className="tableEditorSource editorToolGeneratedSource" role="tabpanel">
                {state.draft?.replacement ?? ''}
              </pre>
            )}
          </aside>
        </div>

        <footer className="tableEditorFooter">
          <TableEditorIssue issue={inspectionIssue} toolIssue={state.issue} />
          <button
            className="isPrimary"
            type="button"
            disabled={
              !editable ||
              state.stage === 'error' ||
              state.stage === 'inserting'
            }
            onClick={onInsert}
          >
            <IconCheck size={16} stroke={1.9} />
            {state.stage === 'inserting'
              ? t('tableEditor.inserting')
              : existing ? t('tableEditor.update') : t('tableEditor.insert')}
          </button>
        </footer>
      </section>
    </div>
  )
}

function TablePreview({ state, loading }: { state: SourceToolState; loading: boolean }): JSX.Element {
  const { t } = useI18n()
  if (state.pages.length > 0) {
    return (
      <div className="tableEditorPreviewPages editorToolPreviewPages">
        {state.pages.map((page) => <img key={page.pageIndex} alt={`${t('tableEditor.preview')} ${page.pageIndex + 1}`} src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(page.svg)}`} />)}
      </div>
    )
  }
  if (loading || state.stage === 'planning' || state.stage === 'compiling') {
    return <TableToolState text={t('tableEditor.compiling')} busy />
  }
  if (state.issue) return <TableToolState text={toolIssueLabel(state.issue, t)} error />
  return <TableToolState text={t('tableEditor.empty')} />
}

function TableEditorIssue({ issue, toolIssue }: { issue: TableEditorIssueCode | string | null; toolIssue: SourceToolIssue | null }): JSX.Element | null {
  const { t } = useI18n()
  if (issue) {
    const label = isTableEditorIssueCode(issue)
      ? t(`tableEditor.issue.${issue}`)
      : isSourceToolIssueCode(issue) ? toolIssueLabel({ code: issue }, t) : issue
    return <p className="tableEditorIssue">{label}</p>
  }
  if (toolIssue) return <p className="tableEditorIssue">{toolIssueLabel(toolIssue, t)}</p>
  return null
}

function isSourceToolIssueCode(value: string): value is 'no-target' | 'finish-lens' | 'stale' {
  return value === 'no-target' || value === 'finish-lens' || value === 'stale'
}

function isTableEditorIssueCode(value: string): value is TableEditorIssueCode {
  return TABLE_EDITOR_ISSUE_CODES.includes(value as TableEditorIssueCode)
}

function TableToolState({ text, busy = false, error = false }: { text: string; busy?: boolean; error?: boolean }): JSX.Element {
  return <div className="tableEditorToolState" data-error={error ? 'true' : undefined}>{busy ? <span className="mathEditorSpinner" aria-hidden="true" /> : null}<span>{text}</span></div>
}

function toolIssueLabel(issue: SourceToolIssue, t: ReturnType<typeof useI18n>['t']): string {
  if (issue.code === 'no-target') return t('tableEditor.noTarget')
  if (issue.code === 'finish-lens') return t('tableEditor.finishLens')
  if (issue.code === 'stale') return t('tableEditor.stale')
  if (issue.code === 'compile') return `${t('tableEditor.compileFailed')} ${issue.detail}`
  return t('tableEditor.compileFailed')
}
