import { useEffect, useState, type JSX } from 'react'
import {
  TABLE_EDITOR_ISSUE_CODES,
  type TableCellContentMode,
  type TableEditorIssueCode,
  type TableEditorModel,
  type TablePreset
} from '@tylina/document-intelligence'
import IconCheck from '@tabler/icons-react/dist/esm/icons/IconCheck.mjs'
import IconTable from '@tabler/icons-react/dist/esm/icons/IconTable.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'

import { useI18n } from '../app/locale'
import { EditorToolPreviewPages } from '../editor-tools/preview-pages'
import type { SourceToolIssue, SourceToolState } from '../editor-tools/use-source-tool-transaction'
import {
  BlankDocumentOption,
  EditorToolResultTabs
} from '../editor-tools/preview-controls'
import type { TableInspectionState } from './use-table-editor-controller'
import type { TableCellRange, TableFillDirection } from './model'
import { TableSpreadsheetGrid } from './spreadsheet-grid'

const STANDARD_PRESETS: TablePreset[] = ['plain', 'header', 'threeLine', 'striped']

export function TableEditorModal({
  isOpen,
  model,
  inspectionState,
  state,
  previewOnBlankDocument,
  canUndo,
  canRedo,
  onCellChange,
  onCellModeChange,
  onAddRow,
  onRemoveRow,
  onAddColumn,
  onRemoveColumn,
  onHeaderChange,
  onPresetChange,
  onFigureChange,
  onCaptionChange,
  onPasteCells,
  onClearCells,
  onFillCells,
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
  onCellModeChange?(row: number, column: number, mode: TableCellContentMode): void
  onAddRow(index?: number): void
  onRemoveRow(index?: number): void
  onAddColumn(index?: number): void
  onRemoveColumn(index?: number): void
  onHeaderChange(enabled: boolean): void
  onPresetChange(preset: TablePreset): void
  onFigureChange(enabled: boolean): void
  onCaptionChange(caption: string): void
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
  onUndo(): void
  onRedo(): void
  onCompositionChange(active: boolean): void
  onPreviewOnBlankDocumentChange(value: boolean): void
  onClose(): void
  onInsert(): void
}): JSX.Element | null {
  const { t } = useI18n()
  const [resultView, setResultView] = useState<'preview' | 'source'>('preview')
  useEffect(() => {
    if (isOpen) setResultView('preview')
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
      if (
        event.key === 'Escape' &&
        state.stage !== 'inserting' &&
        !(event.target instanceof Element &&
          event.target.closest('.tableEditorGridSurface'))
      ) {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true)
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
  const sourceStylePreserved = model.preset === 'custom'
  const structureEditable = editable && inspectionState.stage === 'ready' &&
    inspectionState.inspection.structureEditable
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
              {sourceStylePreserved ? (
                <button
                  type="button"
                  data-table-preset="custom"
                  data-active="true"
                  aria-pressed="true"
                  disabled
                >
                  <span className="tablePresetSwatch is-custom" aria-hidden="true"><i /><i /><i /><i /><i /><i /></span>
                  {t('tableEditor.preset.custom')}
                </button>
              ) : null}
              {STANDARD_PRESETS.map((preset) => (
                <button key={preset} type="button" data-table-preset={preset} data-active={model.preset === preset ? 'true' : undefined} aria-pressed={model.preset === preset} onClick={() => onPresetChange(preset)} disabled={!editable}>
                  <span className={`tablePresetSwatch is-${preset}`} aria-hidden="true"><i /><i /><i /><i /><i /><i /></span>
                  {t(`tableEditor.preset.${preset}`)}
                </button>
              ))}
            </div>
            {sourceStylePreserved ? (
              <p className="tableEditorSourceStyleHint">
                {t('tableEditor.sourceStyleHint')}
              </p>
            ) : null}

            <div className="tableEditorFigureOptions">
              <label>
                <input
                  type="checkbox"
                  checked={model.figure}
                  disabled={!editable || sourceStylePreserved || existingFigure}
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

            <TableSpreadsheetGrid
              model={model}
              editable={editable}
              structureEditable={structureEditable}
              headerEditable={structureEditable && !sourceStylePreserved}
              closeDisabled={state.stage === 'inserting'}
              onCellChange={onCellChange}
              onCellModeChange={(row, column, mode) => {
                onCellModeChange?.(row, column, mode)
              }}
              onAddRow={onAddRow}
              onRemoveRow={onRemoveRow}
              onAddColumn={onAddColumn}
              onRemoveColumn={onRemoveColumn}
              onHeaderChange={onHeaderChange}
              onPasteCells={onPasteCells}
              onClearCells={onClearCells}
              onFillCells={onFillCells}
              onMergeCells={onMergeCells}
              onSplitCell={onSplitCell}
              onRequestClose={onClose}
            />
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
      <EditorToolPreviewPages
        className="tableEditorPreviewPages"
        label={t('tableEditor.preview')}
        pages={state.pages}
      />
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
