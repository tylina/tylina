import { useEffect, useRef, useState } from 'react'
import type { JSX } from 'react'
import IconActivity from '@tabler/icons-react/dist/esm/icons/IconActivity.mjs'
import IconRefresh from '@tabler/icons-react/dist/esm/icons/IconRefresh.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
import type { WorkspaceState } from '@tylina/document-intelligence'

import type { SourceEditorLanguageServiceSession } from '../source-editor/language-service/session'
import type { SourceEditorDocument } from '../source-editor/model'
import type { LoadProfilingTraceRequest } from '@tylina/editor-host/editor-tools'
import { createTinymistSourcePath } from '../source-editor/language-service/bridge'
import {
  createPerfettoOpenTraceMessage,
  loadTinymistDocumentTraceBuffer,
  readTinymistDocumentTrace,
  TINYMIST_PERFETTO_ORIGIN
} from './model'
import { useI18n } from '../app/locale'

interface LoadedTrace {
  buffer: ArrayBuffer
  sourceUrl: string | null
}

export function ProfilingModal({
  isOpen,
  session,
  workspace,
  document,
  loadTraceUrl,
  onClose
}: {
  isOpen: boolean
  session: SourceEditorLanguageServiceSession | null
  workspace: WorkspaceState
  document: SourceEditorDocument
  loadTraceUrl: (request: LoadProfilingTraceRequest) => Promise<ArrayBuffer>
  onClose: () => void
}): JSX.Element | null {
  const { t } = useI18n()
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const [runId, setRunId] = useState(0)
  const [trace, setTrace] = useState<LoadedTrace | null>(null)
  const [error, setError] = useState('')
  const [stage, setStage] = useState<'collecting' | 'opening' | 'ready'>('collecting')

  useEffect(() => {
    if (!isOpen) return
    if (!session) {
      setStage('collecting')
      setTrace(null)
      setError(t('common.notReady'))
      return
    }
    let cancelled = false
    setStage('collecting')
    setError('')
    setTrace(null)
    void session.executeSyncedCommand({
      workspace,
      document,
      command: 'tinymist.getDocumentTrace',
      args: [createTinymistSourcePath({
        workspace,
        filePath: workspace.mainFilePath
      })]
    }).then(readTinymistDocumentTrace).then(async (documentTrace) => ({
      buffer: await loadTinymistDocumentTraceBuffer(documentTrace, loadTraceUrl),
      sourceUrl: documentTrace.tracingUrl
    })).then((loadedTrace) => {
      if (cancelled) return
      setTrace(loadedTrace)
      setStage('opening')
    }).catch((runError: unknown) => {
      if (cancelled) return
      setError(runError instanceof Error ? runError.message : 'Profiling failed')
    })
    return () => {
      cancelled = true
    }
  }, [isOpen, runId, session, workspace.rootPath, document.uri, loadTraceUrl])

  useEffect(() => {
    const iframe = iframeRef.current
    const target = iframe?.contentWindow
    if (!isOpen || !trace || !target) return

    let posted = false
    const onMessage = (event: MessageEvent): void => {
      if (
        posted ||
        event.origin !== TINYMIST_PERFETTO_ORIGIN ||
        event.source !== iframe.contentWindow ||
        event.data !== 'PONG'
      ) return
      posted = true
      window.clearInterval(pingTimer)
      target.postMessage(createPerfettoOpenTraceMessage({
        buffer: trace.buffer,
        title: `Typst Tracing — ${workspace.mainFilePath}`,
        url: trace.sourceUrl ?? window.location.href
      }), TINYMIST_PERFETTO_ORIGIN)
      setStage('ready')
    }
    window.addEventListener('message', onMessage)
    const pingTimer = window.setInterval(
      () => target.postMessage('PING', TINYMIST_PERFETTO_ORIGIN),
      50
    )
    return () => {
      window.clearInterval(pingTimer)
      window.removeEventListener('message', onMessage)
    }
  }, [isOpen, trace, workspace.mainFilePath])

  if (!isOpen) return null

  return (
    <div className="editorToolOverlay profilingOverlay" role="presentation">
      <section
        className="editorToolWindow profilingTool"
        role="dialog"
        aria-modal="true"
        aria-label={t('profiling.title')}
      >
        <header className="editorToolHeader profilingHeader">
          <span><IconActivity size={18} stroke={1.7} aria-hidden="true" /></span>
          <div><h2>{t('profiling.title')}</h2><p>{workspace.mainFilePath}</p></div>
          <div className="profilingHeaderActions">
            <button
              type="button"
              aria-label={t('profiling.runAgain')}
              disabled={stage !== 'ready' || !session}
              onClick={() => setRunId((current) => current + 1)}
            >
              <IconRefresh size={15} stroke={1.8} />
            </button>
            <button type="button" aria-label={`${t('common.close')} ${t('profiling.title')}`} onClick={onClose}>
              <IconX size={17} stroke={1.8} />
            </button>
          </div>
        </header>
        <div className="profilingBody">
          {error ? (
            <div className="profilingStatus">
              <p className="editorToolState isError">{error}</p>
              <button className="editorToolPrimaryButton" type="button" onClick={() => setRunId((current) => current + 1)}>
                <IconRefresh size={14} stroke={1.8} /> {t('profiling.runAgain')}
              </button>
            </div>
          ) : stage !== 'ready' ? (
            <p className="profilingStatus editorToolState">
              {stage === 'collecting' ? t('profiling.collecting') : t('profiling.opening')}
            </p>
          ) : null}
          <iframe
            ref={iframeRef}
            className="profilingPerfetto"
            data-ready={stage === 'ready' ? 'true' : 'false'}
            src={trace ? TINYMIST_PERFETTO_ORIGIN : undefined}
            title="Perfetto Typst tracing"
          />
        </div>
      </section>
    </div>
  )
}
