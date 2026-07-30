import { useEffect, useRef, useState, type JSX } from 'react'
import IconCheck from '@tabler/icons-react/dist/esm/icons/IconCheck.mjs'
import IconSitemap from '@tabler/icons-react/dist/esm/icons/IconSitemap.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'

import { useI18n } from '../app/locale'
import { EditorToolPreviewPages } from '../editor-tools/preview-pages'
import type { SourceToolIssue, SourceToolState } from '../editor-tools/use-source-tool-transaction'
import {
  BlankDocumentOption,
  EditorToolResultTabs
} from '../editor-tools/preview-controls'
import { MermaidFlowchartBuilder } from './flowchart-builder'
import {
  createDecisionMermaidFlowchart,
  createDefaultMermaidFlowchart,
  serializeMermaidFlowchart,
  type MermaidFlowchartModel
} from './flowchart-model'
import type { MermaidInspectionState } from './use-mermaid-editor-controller'

const MERMAID_TEMPLATES = [
  { name: 'flowchart', flowchart: createDecisionMermaidFlowchart() },
  { name: 'sequence', source: 'sequenceDiagram\n  participant A as Alice\n  participant B as Bob\n  A->>B: Hello\n  B-->>A: Hi' },
  { name: 'class', source: 'classDiagram\n  class Document\n  class Editor\n  Editor --> Document' },
  { name: 'state', source: 'stateDiagram-v2\n  [*] --> Editing\n  Editing --> Preview\n  Preview --> Editing' }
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
  const [inputView, setInputView] = useState<'design' | 'source'>('design')
  const [flowchart, setFlowchart] = useState<MermaidFlowchartModel>(
    createDefaultMermaidFlowchart
  )
  const sourceEditorRef = useRef<HTMLTextAreaElement | null>(null)
  const inspectedExisting = inspectionState.stage === 'ready' &&
    inspectionState.inspection.existing
  useEffect(() => {
    if (!isOpen) return
    setResultView('preview')
    setInputView('design')
    setFlowchart(createDefaultMermaidFlowchart())
  }, [isOpen])
  useEffect(() => {
    if (!isOpen || inspectionState.stage !== 'ready') return
    setInputView(inspectedExisting ? 'source' : 'design')
  }, [inspectedExisting, inspectionState.stage, isOpen])
  useEffect(() => {
    if (isOpen && inspectionState.stage === 'ready' && inputView === 'source') {
      sourceEditorRef.current?.focus({ preventScroll: true })
    }
  }, [inputView, inspectionState.stage, isOpen])
  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && state.stage !== 'inserting') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose, state.stage])

  if (!isOpen) return null
  const existing = inspectedExisting
  const ready = inspectionState.stage === 'ready'
  const flowchartSource = serializeMermaidFlowchart(flowchart)
  const canUseVisualEditor = source === flowchartSource

  const applyFlowchart = (next: MermaidFlowchartModel): void => {
    setFlowchart(next)
    onSourceChange(serializeMermaidFlowchart(next))
  }

  const applyTemplate = (template: (typeof MERMAID_TEMPLATES)[number]): void => {
    if ('flowchart' in template) {
      applyFlowchart(template.flowchart)
      setInputView('design')
      return
    }
    onSourceChange(template.source)
    setInputView('source')
  }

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
              {MERMAID_TEMPLATES.map((template) => (
                <button key={template.name} type="button" disabled={!ready} onClick={() => applyTemplate(template)}>
                  {t(`mermaidEditor.template.${template.name}`)}
                </button>
              ))}
            </div>
            <div className="mermaidEditorInputTabs" role="tablist" aria-label={t('mermaidEditor.editMode')}>
              <button
                type="button"
                role="tab"
                aria-selected={inputView === 'design'}
                data-active={inputView === 'design' ? 'true' : undefined}
                disabled={!ready || !canUseVisualEditor}
                title={!canUseVisualEditor ? t('mermaidEditor.visualUnavailable') : undefined}
                onClick={() => setInputView('design')}
              >
                {t('mermaidEditor.design')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={inputView === 'source'}
                data-active={inputView === 'source' ? 'true' : undefined}
                disabled={!ready}
                onClick={() => setInputView('source')}
              >
                {t('mermaidEditor.source')}
              </button>
            </div>
            {inputView === 'design' ? (
              <MermaidFlowchartBuilder
                model={flowchart}
                disabled={!ready}
                onChange={applyFlowchart}
              />
            ) : (
              <label className="mermaidEditorSourceEditor" htmlFor="mermaid-editor-source">
                <span>{t('mermaidEditor.source')}</span>
                <textarea
                  ref={sourceEditorRef}
                  id="mermaid-editor-source"
                  value={source}
                  spellCheck={false}
                  disabled={!ready}
                  onChange={(event) => onSourceChange(event.currentTarget.value)}
                />
              </label>
            )}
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
      <EditorToolPreviewPages
        className="mermaidEditorPreviewPages"
        label={t('mermaidEditor.preview')}
        pages={state.pages}
      />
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
