import { useEffect, useState, type JSX } from 'react'
import {
  TABLE_EDITOR_ISSUE_CODES,
  type TableEditorIssueCode,
  type TableEditorModel,
  type TablePreset
} from '@tylina/document-intelligence'
import {
  IconArrowDown,
  IconArrowLeft,
  IconArrowRight,
  IconArrowUp,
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

const PRESETS: TablePreset[] = ['plain', 'header', 'threeLine', 'striped']

export function TableEditorModal({
  isOpen,
  model,
  inspectionState,
  state,
  previewOnBlankDocument,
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
  onPreviewOnBlankDocumentChange,
  onClose,
  onInsert
}: {
  isOpen: boolean
  model: TableEditorModel
  inspectionState: TableInspectionState
  state: SourceToolState
  previewOnBlankDocument: boolean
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
  onPreviewOnBlankDocumentChange(value: boolean): void
  onClose(): void
  onInsert(): void
}): JSX.Element | null {
  const { t } = useI18n()
  const [resultView, setResultView] = useState<'preview' | 'source'>('preview')
  const [activeCell, setActiveCell] = useState({ row: 0, column: 0 })
  useEffect(() => {
    if (isOpen) {
      setResultView('preview')
      setActiveCell({ row: 0, column: 0 })
    }
  }, [isOpen])
  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && state.stage !== 'inserting') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose, state.stage])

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

  return (
    <div className="editorToolOverlay tableEditorOverlay" role="presentation">
      <section className="editorToolWindow tableEditorTool" role="dialog" aria-modal="true" aria-labelledby="table-editor-title">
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
              </span>
            </div>

            <div className="tableEditorGrid" style={{ gridTemplateColumns: `repeat(${model.columns}, minmax(7.5rem, 1fr))` }}>
              {model.rows.flatMap((row, rowIndex) => row.map((cell, columnIndex) => (
                <textarea
                  key={`${rowIndex}:${columnIndex}`}
                  aria-label={t('tableEditor.cell', { row: rowIndex + 1, column: columnIndex + 1 })}
                  data-header={rowIndex < model.headerRows ? 'true' : undefined}
                  value={cell}
                  rows={2}
                  spellCheck={false}
                  disabled={!editable}
                  data-active={rowIndex === activeRow && columnIndex === activeColumn ? 'true' : undefined}
                  onFocus={() => setActiveCell({ row: rowIndex, column: columnIndex })}
                  onChange={(event) => onCellChange(rowIndex, columnIndex, event.currentTarget.value)}
                  onPaste={(event) => {
                    const value = event.clipboardData.getData('text/plain')
                    if (!value.includes('\t') && !value.includes('\n') && !value.includes('\r')) {
                      return
                    }
                    event.preventDefault()
                    onPasteCells(rowIndex, columnIndex, value)
                  }}
                />
              )))}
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
