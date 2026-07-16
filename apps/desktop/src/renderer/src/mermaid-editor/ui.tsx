import { useEffect, useState, type JSX } from 'react'
import {
  IconCheck,
  IconSitemap,
  IconX
} from '@tabler/icons-react'

import { useI18n } from '../app/locale'
import type { SourceToolIssue, SourceToolState } from '../editor-tools/use-source-tool-transaction'
import {
  BlankDocumentOption,
  EditorToolResultTabs
} from '../editor-tools/preview-controls'
import type { MermaidInspectionState } from './use-mermaid-editor-controller'

const MERMAID_TEMPLATES = [
  ['flowchart', 'flowchart TD\n  A[Start] --> B{Decision}\n  B -->|Yes| C[Done]\n  B -->|No| A'],
  ['sequence', 'sequenceDiagram\n  participant A as Alice\n  participant B as Bob\n  A->>B: Hello\n  B-->>A: Hi'],
  ['class', 'classDiagram\n  class Document\n  class Editor\n  Editor --> Document'],
  ['state', 'stateDiagram-v2\n  [*] --> Editing\n  Editing --> Preview\n  Preview --> Editing']
] as const

export function MermaidEditorModal({
  isOpen,
  source,
  inspectionState,
  state,
  previewOnBlankDocument,
  onSourceChange,
  onPreviewOnBlankDocumentChange,
  onClose,
  onInsert
}: {
  isOpen: boolean
  source: string
  inspectionState: MermaidInspectionState
  state: SourceToolState
  previewOnBlankDocument: boolean
  onSourceChange(value: string): void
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
      if (event.key === 'Escape' && state.stage !== 'inserting') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose, state.stage])

  if (!isOpen) return null
  const existing = inspectionState.stage === 'ready' && inspectionState.inspection.existing
  const ready = inspectionState.stage === 'ready'

  return (
    <div className="editorToolOverlay mermaidEditorOverlay" role="presentation">
      <section className="editorToolWindow mermaidEditorTool" role="dialog" aria-modal="true" aria-labelledby="mermaid-editor-title">
        <header className="editorToolHeader">
          <span><IconSitemap size={19} stroke={1.7} aria-hidden="true" /></span>
          <div>
            <h2 id="mermaid-editor-title">{t('mermaidEditor.title')}</h2>
            <p>{existing ? t('mermaidEditor.editSubtitle') : t('mermaidEditor.insertSubtitle')}</p>
          </div>
          <button type="button" aria-label={`${t('common.close')} ${t('mermaidEditor.title')}`} disabled={state.stage === 'inserting'} onClick={onClose}>
            <IconX size={17} stroke={1.8} />
          </button>
        </header>

        <div className="mermaidEditorBody">
          <section className="mermaidEditorSourcePane">
            <div className="mermaidEditorTemplates" role="group" aria-label={t('mermaidEditor.templates')}>
              {MERMAID_TEMPLATES.map(([name, value]) => (
                <button key={name} type="button" disabled={!ready} onClick={() => onSourceChange(value)}>
                  {t(`mermaidEditor.template.${name}`)}
                </button>
              ))}
            </div>
            <label htmlFor="mermaid-editor-source">{t('mermaidEditor.source')}</label>
            <textarea
              id="mermaid-editor-source"
              autoFocus
              value={source}
              spellCheck={false}
              disabled={!ready}
              onChange={(event) => onSourceChange(event.currentTarget.value)}
            />
          </section>

          <aside className="mermaidEditorPreviewPane editorToolResultPane">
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
              <MermaidPreview state={state} loading={inspectionState.stage === 'loading'} />
            ) : (
              <pre className="mermaidEditorGeneratedSource editorToolGeneratedSource" role="tabpanel">
                {state.draft?.replacement ?? ''}
              </pre>
            )}
          </aside>
        </div>

        <footer className="mermaidEditorFooter">
          <MermaidEditorIssue inspectionState={inspectionState} issue={state.issue} />
          <button
            className="isPrimary"
            type="button"
            disabled={
              !ready ||
              !source.trim() ||
              state.stage === 'error' ||
              state.stage === 'inserting'
            }
            onClick={onInsert}
          >
            <IconCheck size={16} stroke={1.9} />
            {state.stage === 'inserting'
              ? t('mermaidEditor.inserting')
              : existing ? t('mermaidEditor.update') : t('mermaidEditor.insert')}
          </button>
        </footer>
      </section>
    </div>
  )
}

function MermaidPreview({ state, loading }: { state: SourceToolState; loading: boolean }): JSX.Element {
  const { t } = useI18n()
  if (state.pages.length > 0) {
    return (
      <div className="mermaidEditorPreviewPages editorToolPreviewPages">
        {state.pages.map((page) => (
          <img key={page.pageIndex} alt={`${t('mermaidEditor.preview')} ${page.pageIndex + 1}`} src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(page.svg)}`} />
        ))}
      </div>
    )
  }
  if (loading || state.stage === 'planning' || state.stage === 'compiling') {
    return <MermaidToolState text={t('mermaidEditor.compiling')} busy />
  }
  if (state.issue) return <MermaidToolState text={toolIssueLabel(state.issue, t)} error />
  return <MermaidToolState text={t('mermaidEditor.empty')} />
}

function MermaidEditorIssue({
  inspectionState,
  issue
}: {
  inspectionState: MermaidInspectionState
  issue: SourceToolIssue | null
}): JSX.Element | null {
  const { t } = useI18n()
  const detail = inspectionState.stage === 'error'
    ? inspectionState.detail
    : issue ? toolIssueLabel(issue, t) : null
  return detail ? <p className="mermaidEditorIssue">{detail}</p> : null
}

function MermaidToolState({ text, busy = false, error = false }: { text: string; busy?: boolean; error?: boolean }): JSX.Element {
  return <div className="mermaidEditorToolState" data-error={error ? 'true' : undefined}>{busy ? <span className="mathEditorSpinner" aria-hidden="true" /> : null}<span>{text}</span></div>
}

function toolIssueLabel(issue: SourceToolIssue, t: ReturnType<typeof useI18n>['t']): string {
  if (issue.code === 'no-target') return t('mermaidEditor.noTarget')
  if (issue.code === 'finish-lens') return t('mermaidEditor.finishLens')
  if (issue.code === 'stale') return t('mermaidEditor.stale')
  if (issue.code === 'compile') return `${t('mermaidEditor.compileFailed')} ${issue.detail}`
  return t('mermaidEditor.compileFailed')
}
