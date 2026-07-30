import { useEffect, useRef, useState, type JSX } from 'react'
import IconAlertTriangle from '@tabler/icons-react/dist/esm/icons/IconAlertTriangle.mjs'
import IconArrowsExchange from '@tabler/icons-react/dist/esm/icons/IconArrowsExchange.mjs'
import IconCheck from '@tabler/icons-react/dist/esm/icons/IconCheck.mjs'
import IconRefresh from '@tabler/icons-react/dist/esm/icons/IconRefresh.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'

import { useI18n } from '../app/locale'
import {
  QUIVER_BRIDGE_VERSION,
  normalizeQuiverBridgeMessage,
  type QuiverExportResult
} from './model'
import type { QuiverToolIssue, QuiverToolState } from './use-quiver-controller'
import {
  BlankDocumentOption,
  EditorToolResultTabs
} from '../editor-tools/preview-controls'
import { EditorToolPreviewPages } from '../editor-tools/preview-pages'

export function QuiverToolModal({
  isOpen,
  state,
  previewOnBlankDocument,
  onClose,
  onPreview,
  onPreviewOnBlankDocumentChange,
  onInsert,
  onBridgeError,
  editorUrl = './quiver/index.html'
}: {
  isOpen: boolean
  state: QuiverToolState
  previewOnBlankDocument: boolean
  onClose(): void
  onPreview(result: QuiverExportResult): Promise<void>
  onPreviewOnBlankDocumentChange(value: boolean): void
  onInsert(): void
  onBridgeError(detail: string): void
  editorUrl?: string
}): JSX.Element | null {
  const { t } = useI18n()
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const requestIdRef = useRef(0)
  const pendingRequestIdRef = useRef<number | null>(null)
  const [isBridgeReady, setIsBridgeReady] = useState(false)
  const [isExporting, setIsExporting] = useState(false)
  const [resultView, setResultView] = useState<'preview' | 'source'>('preview')

  useEffect(() => {
    if (!isOpen) {
      pendingRequestIdRef.current = null
      setIsBridgeReady(false)
      setIsExporting(false)
      setResultView('preview')
      return
    }

    const handleMessage = (event: MessageEvent<unknown>): void => {
      if (event.source !== iframeRef.current?.contentWindow) return
      const message = normalizeQuiverBridgeMessage(event.data)
      if (!message) return
      if (message.kind === 'ready') {
        setIsBridgeReady(true)
        return
      }
      const requestId = message.kind === 'export'
        ? message.result.requestId
        : message.requestId
      if (requestId !== pendingRequestIdRef.current) return
      pendingRequestIdRef.current = null
      setIsExporting(false)
      if (message.kind === 'error') {
        onBridgeError(message.message)
        return
      }
      void onPreview(message.result)
    }

    const handleKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key === 'Escape' && state.stage !== 'inserting') onClose()
    }
    window.addEventListener('message', handleMessage)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('message', handleMessage)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen, onBridgeError, onClose, onPreview, state.stage])

  if (!isOpen) return null

  const requestPreview = (): void => {
    const target = iframeRef.current?.contentWindow
    if (!target || !isBridgeReady || state.stage === 'inserting') return
    const requestId = ++requestIdRef.current
    pendingRequestIdRef.current = requestId
    setIsExporting(true)
    target.postMessage({
      type: 'tylina:quiver-export',
      version: QUIVER_BRIDGE_VERSION,
      requestId
    }, '*')
  }

  const canPreview = isBridgeReady && state.issue?.code !== 'no-target' &&
    state.issue?.code !== 'finish-lens' && state.stage !== 'inserting'

  return (
    <div className="editorToolOverlay quiverToolOverlay" role="presentation">
      <section
        className="editorToolWindow quiverTool"
        role="dialog"
        aria-modal="true"
        aria-labelledby="quiver-tool-title"
      >
        <header className="editorToolHeader">
          <span><IconArrowsExchange size={18} stroke={1.7} aria-hidden="true" /></span>
          <div>
            <h2 id="quiver-tool-title">{t('quiver.title')}</h2>
            <p>{t('quiver.subtitle')}</p>
          </div>
          <button
            type="button"
            aria-label={`${t('common.close')} ${t('quiver.title')}`}
            disabled={state.stage === 'inserting'}
            onClick={onClose}
          >
            <IconX size={17} stroke={1.8} />
          </button>
        </header>

        <div className="quiverToolBody">
          <div className="quiverCanvasPane">
            {!isBridgeReady ? (
              <span className="quiverCanvasStatus">{t('quiver.waiting')}</span>
            ) : null}
            <iframe
              ref={iframeRef}
              title={t('quiver.title')}
              src={editorUrl}
              sandbox="allow-scripts allow-same-origin"
              referrerPolicy="no-referrer"
            />
          </div>

          <aside className="quiverPreviewPane editorToolResultPane">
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
              <QuiverPreview state={state} isExporting={isExporting} />
            ) : (
              <div className="quiverSourcePanel" role="tabpanel">
                <SourcePatch state={state} />
              </div>
            )}
          </aside>
        </div>

        <footer className="quiverToolFooter">
          <QuiverIssue issue={state.issue} />
          <div className="quiverToolActions">
            <button
              type="button"
              disabled={!canPreview || isExporting}
              onClick={requestPreview}
            >
              <IconRefresh size={16} stroke={1.8} />
              {state.draft ? t('quiver.refreshPreview') : t('quiver.preview')}
            </button>
            <button
              className="isPrimary"
              type="button"
              disabled={
                state.stage === 'idle' ||
                state.stage === 'error' ||
                state.stage === 'inserting'
              }
              onClick={onInsert}
            >
              <IconCheck size={16} stroke={1.9} />
              {state.stage === 'inserting' ? t('quiver.inserting') : t('quiver.insert')}
            </button>
          </div>
        </footer>
      </section>
    </div>
  )
}

function QuiverPreview({
  state,
  isExporting
}: {
  state: QuiverToolState
  isExporting: boolean
}): JSX.Element {
  const { t } = useI18n()
  if (state.pages.length > 0) {
    return (
      <EditorToolPreviewPages
        className="quiverPreviewPages"
        label={t('quiver.typstPreview')}
        pages={state.pages}
      />
    )
  }
  if (isExporting) return <ToolState text={t('quiver.exporting')} busy />
  if (state.stage === 'planning' || state.stage === 'compiling') {
    return <ToolState text={t('quiver.compiling')} busy />
  }
  if (state.issue) return <ToolState text={issueLabel(state.issue, t)} error />
  return <ToolState text={t('quiver.drawFirst')} />
}

function SourcePatch({ state }: { state: QuiverToolState }): JSX.Element {
  const { t } = useI18n()
  if (!state.draft) return <ToolState text={t('quiver.drawFirst')} />
  return (
    <div className="quiverSourceDiff">
      <span>{t('quiver.before')}</span>
      <pre>{state.draft.edit.before || '∅'}</pre>
      <span>{t('quiver.after')}</span>
      <pre>{state.draft.edit.replacement}</pre>
      {state.draft.incompatibilities.length > 0 ? (
        <p className="quiverCompatibilityWarning">
          <IconAlertTriangle size={14} stroke={1.8} />
          {t('quiver.incompatibilities', {
            items: state.draft.incompatibilities.join(', ')
          })}
        </p>
      ) : null}
    </div>
  )
}

function QuiverIssue({ issue }: { issue: QuiverToolIssue | null }): JSX.Element | null {
  const { t } = useI18n()
  if (!issue) return null
  return (
    <p className="quiverToolIssue" title={'detail' in issue ? issue.detail : undefined}>
      <IconAlertTriangle size={14} stroke={1.8} />
      <span>{issueLabel(issue, t)}</span>
    </p>
  )
}

function ToolState({
  text,
  busy = false,
  error = false
}: {
  text: string
  busy?: boolean
  error?: boolean
}): JSX.Element {
  return (
    <div className="quiverToolState" data-error={error ? 'true' : undefined}>
      {busy ? <span className="quiverSpinner" aria-hidden="true" /> : null}
      <span>{text}</span>
    </div>
  )
}

function issueLabel(
  issue: QuiverToolIssue,
  t: ReturnType<typeof useI18n>['t']
): string {
  if (issue.code === 'no-target') return t('quiver.noTarget')
  if (issue.code === 'finish-lens') return t('quiver.finishLens')
  if (issue.code === 'stale') return t('quiver.stale')
  if (issue.code === 'compile') return `${t('quiver.compileFailed')} ${issue.detail}`
  if (issue.code === 'bridge') return issue.detail
  return t('quiver.compileFailed')
}
