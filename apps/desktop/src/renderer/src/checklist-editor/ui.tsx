import { useEffect, type JSX } from 'react'
import {
  CHECKLIST_ITEM_STATUSES,
  type ChecklistEditorModel,
  type ChecklistItemStatus
} from '@tylina/document-intelligence'
import {
  IconArrowDown,
  IconArrowUp,
  IconCheck,
  IconChecklist,
  IconCode,
  IconPhoto,
  IconPlus,
  IconTrash,
  IconX
} from '@tabler/icons-react'

import { useI18n } from '../app/locale'
import type {
  SourceToolIssue,
  SourceToolState
} from '../editor-tools/use-source-tool-transaction'

export function ChecklistEditorModal({
  isOpen,
  model,
  state,
  onItemChange,
  onAddItem,
  onRemoveItem,
  onMoveItem,
  onLightChange,
  onClose,
  onInsert
}: {
  isOpen: boolean
  model: ChecklistEditorModel
  state: SourceToolState
  onItemChange(index: number, update: { status?: ChecklistItemStatus; text?: string }): void
  onAddItem(): void
  onRemoveItem(index: number): void
  onMoveItem(index: number, direction: -1 | 1): void
  onLightChange(light: boolean): void
  onClose(): void
  onInsert(): void
}): JSX.Element | null {
  const { t } = useI18n()
  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && state.stage !== 'inserting') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose, state.stage])

  if (!isOpen) return null
  return (
    <div className="editorToolOverlay checklistEditorOverlay" role="presentation">
      <section className="editorToolWindow checklistEditorTool" role="dialog" aria-modal="true" aria-labelledby="checklist-editor-title">
        <header className="editorToolHeader">
          <span><IconChecklist size={19} stroke={1.7} aria-hidden="true" /></span>
          <div>
            <h2 id="checklist-editor-title">{t('checklistEditor.title')}</h2>
            <p>{t('checklistEditor.subtitle')}</p>
          </div>
          <button type="button" aria-label={`${t('common.close')} ${t('checklistEditor.title')}`} disabled={state.stage === 'inserting'} onClick={onClose}>
            <IconX size={17} stroke={1.8} />
          </button>
        </header>

        <div className="checklistEditorBody">
          <section className="checklistEditorDesignPane">
            <div className="checklistEditorListHeader">
              <strong>{t('checklistEditor.items')}</strong>
              <label>
                <input type="checkbox" checked={model.light} onChange={(event) => onLightChange(event.currentTarget.checked)} />
                {t('checklistEditor.light')}
              </label>
            </div>
            <div className="checklistEditorItems">
              {model.items.map((item, index) => (
                <div className="checklistEditorItem" key={index}>
                  <span className="checklistEditorItemNumber">{index + 1}</span>
                  <select
                    aria-label={`${t('checklistEditor.status')} ${index + 1}`}
                    value={item.status}
                    onChange={(event) => onItemChange(index, { status: event.currentTarget.value as ChecklistItemStatus })}
                  >
                    {CHECKLIST_ITEM_STATUSES.map((status) => (
                      <option key={status} value={status}>{t(`checklistEditor.status.${status}`)}</option>
                    ))}
                  </select>
                  <input
                    autoFocus={index === 0}
                    aria-label={`${t('checklistEditor.task')} ${index + 1}`}
                    value={item.text}
                    onChange={(event) => onItemChange(index, { text: event.currentTarget.value })}
                  />
                  <span className="checklistEditorItemActions">
                    <button type="button" title={t('checklistEditor.moveUp')} disabled={index === 0} onClick={() => onMoveItem(index, -1)}><IconArrowUp size={15} /></button>
                    <button type="button" title={t('checklistEditor.moveDown')} disabled={index === model.items.length - 1} onClick={() => onMoveItem(index, 1)}><IconArrowDown size={15} /></button>
                    <button type="button" title={t('checklistEditor.remove')} disabled={model.items.length === 1} onClick={() => onRemoveItem(index)}><IconTrash size={15} /></button>
                  </span>
                </div>
              ))}
            </div>
            <button className="checklistEditorAdd" type="button" disabled={model.items.length >= 200} onClick={onAddItem}>
              <IconPlus size={15} />{t('checklistEditor.add')}
            </button>
          </section>

          <aside className="checklistEditorPreviewPane">
            <section className="checklistEditorPreviewSection">
              <h3><IconPhoto size={15} stroke={1.7} />{t('checklistEditor.preview')}</h3>
              <ChecklistPreview state={state} />
            </section>
            <section className="checklistEditorPreviewSection checklistEditorGeneratedSource">
              <h3><IconCode size={15} stroke={1.7} />{t('checklistEditor.generatedSource')}</h3>
              <pre>{state.draft?.replacement ?? ''}</pre>
            </section>
          </aside>
        </div>

        <footer className="checklistEditorFooter">
          {state.issue ? <p className="checklistEditorIssue">{toolIssueLabel(state.issue, t)}</p> : null}
          <button className="isPrimary" type="button" disabled={state.stage !== 'ready'} onClick={onInsert}>
            <IconCheck size={16} stroke={1.9} />
            {state.stage === 'inserting' ? t('checklistEditor.inserting') : t('checklistEditor.insert')}
          </button>
        </footer>
      </section>
    </div>
  )
}

function ChecklistPreview({ state }: { state: SourceToolState }): JSX.Element {
  const { t } = useI18n()
  if (state.stage === 'planning' || state.stage === 'compiling') {
    return <ChecklistToolState text={t('checklistEditor.compiling')} busy />
  }
  if (state.issue) return <ChecklistToolState text={toolIssueLabel(state.issue, t)} error />
  if (state.pages.length === 0) return <ChecklistToolState text={t('checklistEditor.empty')} />
  return (
    <div className="checklistEditorPreviewPages">
      {state.pages.map((page) => (
        <img key={page.pageIndex} alt={`${t('checklistEditor.preview')} ${page.pageIndex + 1}`} src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(page.svg)}`} />
      ))}
    </div>
  )
}

function ChecklistToolState({ text, busy = false, error = false }: { text: string; busy?: boolean; error?: boolean }): JSX.Element {
  return <div className="checklistEditorToolState" data-error={error ? 'true' : undefined}>{busy ? <span className="mathEditorSpinner" aria-hidden="true" /> : null}<span>{text}</span></div>
}

function toolIssueLabel(issue: SourceToolIssue, t: ReturnType<typeof useI18n>['t']): string {
  if (issue.code === 'no-target') return t('checklistEditor.noTarget')
  if (issue.code === 'finish-lens') return t('checklistEditor.finishLens')
  if (issue.code === 'stale') return t('checklistEditor.stale')
  if (issue.code === 'compile') return `${t('checklistEditor.compileFailed')} ${issue.detail}`
  return t('checklistEditor.compileFailed')
}
