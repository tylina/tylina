import { lazy, Suspense, useEffect, useRef, useState, type JSX } from 'react'
import IconCheck from '@tabler/icons-react/dist/esm/icons/IconCheck.mjs'
import IconEye from '@tabler/icons-react/dist/esm/icons/IconEye.mjs'
import IconEyeOff from '@tabler/icons-react/dist/esm/icons/IconEyeOff.mjs'
import IconSitemap from '@tabler/icons-react/dist/esm/icons/IconSitemap.mjs'
import IconTemplate from '@tabler/icons-react/dist/esm/icons/IconTemplate.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'

import { useI18n } from '../app/locale'
import { EditorToolPreviewPages } from '../editor-tools/preview-pages'
import type { SourceToolIssue, SourceToolState } from '../editor-tools/use-source-tool-transaction'
import {
  BlankDocumentOption,
  EditorToolResultTabs
} from '../editor-tools/preview-controls'
import {
  convertOpenFlowKitDiagram,
  parseOpenFlowKitMermaid,
  serializeOpenFlowKitMermaid,
  type OpenFlowKitDiagram
} from './openflowkit/model'
import {
  DEFAULT_MERMAID_SOURCE,
  OPENFLOWKIT_MERMAID_TEMPLATES,
  type OpenFlowKitTemplate
} from './openflowkit/templates'
import type { MermaidInspectionState } from './use-mermaid-editor-controller'

const SOURCE_PARSE_DELAY_MS = 100
const OpenFlowKitCanvas = lazy(async () => {
  const module = await import('./openflowkit/canvas')
  return { default: module.OpenFlowKitCanvas }
})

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
  const [previewVisible, setPreviewVisible] = useState(true)
  const [diagram, setDiagram] = useState<OpenFlowKitDiagram>(() =>
    parseOpenFlowKitMermaid(DEFAULT_MERMAID_SOURCE)
  )
  const sourceEditorRef = useRef<HTMLTextAreaElement | null>(null)
  const inspectedExisting = inspectionState.stage === 'ready' &&
    inspectionState.inspection.existing
  useEffect(() => {
    if (!isOpen) return
    setResultView('preview')
    setInputView('design')
    setPreviewVisible(true)
    setDiagram(parseOpenFlowKitMermaid(DEFAULT_MERMAID_SOURCE))
  }, [isOpen])
  useEffect(() => {
    if (!isOpen || inspectionState.stage !== 'ready') return
    const inspected = parseOpenFlowKitMermaid(inspectionState.inspection.model.source)
    setDiagram(inspected)
    setInputView(canOpenVisualEditor(inspected) ? 'design' : 'source')
  }, [inspectionState, isOpen])
  useEffect(() => {
    if (!isOpen || inspectionState.stage !== 'ready') return
    const timer = window.setTimeout(() => {
      setDiagram((current) => current.source === source
        ? current
        : parseOpenFlowKitMermaid(source))
    }, SOURCE_PARSE_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [inspectionState.stage, isOpen, source])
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
  const canUseVisualEditor = canOpenVisualEditor(diagram)

  const applyDiagram = (next: OpenFlowKitDiagram): void => {
    const nextSource = serializeOpenFlowKitMermaid(next)
    setDiagram(next)
    onSourceChange(nextSource)
  }

  const applyTemplate = (template: OpenFlowKitTemplate): void => {
    setDiagram(parseOpenFlowKitMermaid(template.source))
    onSourceChange(template.source)
    setInputView('design')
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

        <div className="mermaidEditorBody" data-preview-visible={previewVisible ? 'true' : 'false'}>
          <section className="mermaidEditorSourcePane">
            <div className="mermaidEditorWorkspaceHeader">
              <label className="mermaidEditorTemplatePicker">
                <IconTemplate size={16} stroke={1.75} />
                <span>{t('mermaidEditor.templates')}</span>
                <select
                  aria-label={t('mermaidEditor.templates')}
                  value={templateNameForDiagram(diagram)}
                  disabled={!ready}
                  onChange={(event) => {
                    const template = OPENFLOWKIT_MERMAID_TEMPLATES.find(
                      (candidate) => candidate.name === event.currentTarget.value
                    )
                    if (template) applyTemplate(template)
                  }}
                >
                  {OPENFLOWKIT_MERMAID_TEMPLATES.map((template) => (
                    <option key={template.name} value={template.name}>
                      {t(`mermaidEditor.template.${template.name}`)}
                    </option>
                  ))}
                </select>
              </label>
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
              <button
                className="mermaidEditorPreviewToggle"
                type="button"
                aria-pressed={previewVisible}
                title={previewVisible
                  ? t('mermaidEditor.hidePreview')
                  : t('mermaidEditor.showPreview')}
                onClick={() => setPreviewVisible((value) => !value)}
              >
                {previewVisible ? <IconEyeOff size={16} /> : <IconEye size={16} />}
                <span>{previewVisible
                  ? t('mermaidEditor.hidePreview')
                  : t('mermaidEditor.showPreview')}</span>
              </button>
            </div>
            {inputView === 'design' ? (
              <MermaidVisualEditor
                diagram={diagram}
                disabled={!ready}
                onChange={applyDiagram}
                onUseSource={() => setInputView('source')}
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

          <aside className="mermaidEditorPreviewPane editorToolResultPane" aria-hidden={!previewVisible}>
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

function templateNameForDiagram(diagram: OpenFlowKitDiagram): OpenFlowKitTemplate['name'] {
  if (diagram.diagramType === 'sequence') return 'sequence'
  if (diagram.diagramType === 'classDiagram') return 'class'
  if (diagram.diagramType === 'stateDiagram') return 'state'
  if (diagram.diagramType === 'erDiagram') return 'er'
  if (diagram.diagramType === 'mindmap') return 'mindmap'
  if (diagram.diagramType === 'journey') return 'journey'
  if (diagram.diagramType === 'architecture') return 'architecture'
  return 'flowchart'
}

function canOpenVisualEditor(diagram: OpenFlowKitDiagram): boolean {
  return diagram.importState === 'editable_full' ||
    diagram.importState === 'editable_partial'
}

function MermaidVisualEditor({
  diagram,
  disabled,
  onChange,
  onUseSource
}: {
  diagram: OpenFlowKitDiagram
  disabled: boolean
  onChange(diagram: OpenFlowKitDiagram): void
  onUseSource(): void
}): JSX.Element {
  const { t } = useI18n()
  if (diagram.importState === 'editable_full') {
    return (
      <Suspense fallback={<MermaidToolState text={t('mermaidEditor.loadingCanvas')} busy />}>
        <OpenFlowKitCanvas diagram={diagram} disabled={disabled} onChange={onChange} />
      </Suspense>
    )
  }
  if (diagram.importState === 'editable_partial') {
    return (
      <section className="mermaidEditorImportNotice" data-state="partial">
        <strong>{t('mermaidEditor.partialTitle')}</strong>
        <p>{t('mermaidEditor.partialDescription')}</p>
        {diagram.diagnostics.length > 0 ? (
          <ul>{diagram.diagnostics.map((diagnostic) => <li key={diagnostic}>{diagnostic}</li>)}</ul>
        ) : null}
        <div>
          <button type="button" disabled={disabled} onClick={onUseSource}>
            {t('mermaidEditor.keepSource')}
          </button>
          <button
            className="isPrimary"
            type="button"
            disabled={disabled}
            onClick={() => onChange(convertOpenFlowKitDiagram(diagram))}
          >
            {t('mermaidEditor.convert')}
          </button>
        </div>
      </section>
    )
  }
  return (
    <section className="mermaidEditorImportNotice" data-state="unavailable">
      <strong>{t('mermaidEditor.visualUnavailableTitle')}</strong>
      <p>{t('mermaidEditor.visualUnavailable')}</p>
      <button type="button" onClick={onUseSource}>{t('mermaidEditor.useSource')}</button>
    </section>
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
