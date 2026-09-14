import { useEffect, useMemo, useRef, useState } from 'react'
import {
  compilerFeaturesKey,
  type WorkspaceState
} from '@tylina/document-intelligence'

import type {
  ExportApi,
  ExportDestination,
  WriteExportResultResponse
} from '@tylina/editor-host/export'
import type { SourceEditorLanguageServiceSession } from '../source-editor/language-service/session'
import {
  chooseExportDestination,
  executeExport,
  executeExportPreview,
  type ExportPreview,
  type PresentationModelCompiler
} from './execution'
import { createDefaultExportSettings, type ExportSettings } from './model'

export type QuickExportNoticeState =
  | { kind: 'running'; message: string }
  | { kind: 'success'; message: string }
  | { kind: 'error'; message: string }
  | null

export function useExportController({
  api,
  session,
  getWorkspace,
  canExport,
  documentIntelligence
}: {
  api: ExportApi | undefined
  session: SourceEditorLanguageServiceSession | null
  getWorkspace(): WorkspaceState
  canExport: boolean
  documentIntelligence?: PresentationModelProvider
}): {
  isExportToolOpen: boolean
  quickExportNotice: QuickExportNoticeState
  closeExportTool(): void
  chooseDestination(settings: ExportSettings): Promise<ExportDestination | null>
  previewExport(settings: ExportSettings, signal?: AbortSignal): Promise<ExportPreview>
  runExport(
    settings: ExportSettings,
    destination: ExportDestination | null,
    reveal: boolean,
    signal?: AbortSignal
  ): Promise<WriteExportResultResponse>
} {
  const [isExportToolOpen, setIsExportToolOpen] = useState(false)
  const [quickExportNotice, setQuickExportNotice] = useState<QuickExportNoticeState>(null)
  const getWorkspaceRef = useRef(getWorkspace)
  const canExportRef = useRef(canExport)
  const noticeTimerRef = useRef<number | null>(null)
  const presentationCompiler = useMemo(
    () => documentIntelligence
      ? createCachedPresentationCompiler(documentIntelligence)
      : undefined,
    [documentIntelligence]
  )
  getWorkspaceRef.current = getWorkspace
  canExportRef.current = canExport

  useEffect(() => {
    if (!api) {
      return
    }
    const disposeQuickPdf = api.onQuickPdf(() => {
      if (!canExportRef.current || !session) {
        showNotice({ kind: 'error', message: 'Choose a main Typst file before exporting' })
        return
      }
      void runQuickPdf({ api, session, workspace: getWorkspaceRef.current(), showNotice })
    })
    const disposeShowTool = api.onShowTool(() => {
      if (!canExportRef.current || !session) {
        showNotice({ kind: 'error', message: 'Choose a main Typst file before exporting' })
        return
      }
      setIsExportToolOpen(true)
    })
    return () => {
      disposeQuickPdf()
      disposeShowTool()
    }
  }, [api, session])

  useEffect(
    () => () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current)
      }
    },
    []
  )

  return {
    isExportToolOpen,
    quickExportNotice,
    closeExportTool() {
      setIsExportToolOpen(false)
    },
    async chooseDestination(settings) {
      const ready = requireExportDependencies({ api, session, canExport })
      return chooseExportDestination({
        api: ready.api,
        workspace: getWorkspaceRef.current(),
        settings
      })
    },
    async previewExport(settings, signal) {
      const ready = requireExportDependencies({ api, session, canExport })
      return executeExportPreview({
        api: ready.api,
        session: ready.session,
        workspace: getWorkspaceRef.current(),
        settings,
        documentIntelligence: presentationCompiler,
        signal
      })
    },
    async runExport(settings, destination, reveal, signal) {
      const ready = requireExportDependencies({ api, session, canExport })
      return executeExport({
        api: ready.api,
        session: ready.session,
        workspace: getWorkspaceRef.current(),
        settings,
        destination,
        reveal,
        documentIntelligence: presentationCompiler,
        signal
      })
    }
  }

  function showNotice(notice: Exclude<QuickExportNoticeState, null>): void {
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current)
      noticeTimerRef.current = null
    }
    setQuickExportNotice(notice)
    if (notice.kind !== 'running') {
      noticeTimerRef.current = window.setTimeout(() => {
        setQuickExportNotice(null)
        noticeTimerRef.current = null
      }, notice.kind === 'error' ? 4500 : 2600)
    }
  }
}

export function createCachedPresentationCompiler(
  provider: PresentationModelProvider
): PresentationModelCompiler {
  interface CacheEntry {
    key: string
    requestId: string
    promise: ReturnType<PresentationModelCompiler['compilePresentationModel']>
    consumers: Set<symbol>
    settled: boolean
  }
  let cached: CacheEntry | null = null
  let requestSerial = 0
  return {
    compilePresentationModel(request, signal) {
      signal?.throwIfAborted()
      const key = presentationModelCacheKey(request.workspace)
      let entry = cached?.key === key ? cached : null
      if (!entry) {
        const requestId = `export-presentation-${Date.now().toString(36)}-${++requestSerial}`
        const promise = provider.compilePresentationModel({ ...request, requestId })
        entry = { key, requestId, promise, consumers: new Set(), settled: false }
        cached = entry
        void promise.then(
          () => { entry!.settled = true },
          () => {
            entry!.settled = true
            if (cached === entry) cached = null
          }
        )
      }
      return observePresentationPromise(entry, signal, () => {
        if (entry!.settled || entry!.consumers.size > 0) return
        if (cached === entry) cached = null
        void provider.cancelRequest?.(entry!.requestId).catch(() => undefined)
      })
    }
  }
}

export interface PresentationModelProvider {
  compilePresentationModel(request: {
    workspace: WorkspaceState
    requestId?: string
  }): ReturnType<PresentationModelCompiler['compilePresentationModel']>
  cancelRequest?(requestId: string): Promise<void>
}

function observePresentationPromise<T>(
  entry: { promise: Promise<T>; consumers: Set<symbol> },
  signal?: AbortSignal,
  abandoned?: () => void
): Promise<T> {
  signal?.throwIfAborted()
  const consumer = Symbol('presentation-consumer')
  entry.consumers.add(consumer)
  return new Promise<T>((resolve, reject) => {
    let finished = false
    const finish = (error: unknown, value?: T) => {
      if (finished) return
      finished = true
      signal?.removeEventListener('abort', abort)
      entry.consumers.delete(consumer)
      if (error) reject(error)
      else resolve(value as T)
    }
    const abort = () => {
      finish(signal?.reason ?? new DOMException('Export preview cancelled', 'AbortError'))
      abandoned?.()
    }
    signal?.addEventListener('abort', abort, { once: true })
    void entry.promise.then(
      (value) => finish(null, value),
      (error) => finish(error)
    )
  })
}

function presentationModelCacheKey(workspace: WorkspaceState): string {
  return [
    workspace.rootPath,
    workspace.mainFilePath,
    workspace.sourceRevision,
    workspace.diskRevision ?? '',
    compilerFeaturesKey(workspace.experimentalFeatures)
  ].join('\u0000')
}

async function runQuickPdf({
  api,
  session,
  workspace,
  showNotice
}: {
  api: ExportApi
  session: SourceEditorLanguageServiceSession
  workspace: WorkspaceState
  showNotice: (notice: Exclude<QuickExportNoticeState, null>) => void
}): Promise<void> {
  showNotice({ kind: 'running', message: 'Exporting PDF' })
  try {
    await executeExport({
      api,
      session,
      workspace,
      settings: createDefaultExportSettings('pdf'),
      destination: null,
      reveal: true
    })
    showNotice({ kind: 'success', message: 'PDF exported' })
  } catch (error) {
    showNotice({
      kind: 'error',
      message: error instanceof Error ? error.message : 'PDF export failed'
    })
  }
}

function requireExportDependencies({
  api,
  session,
  canExport
}: {
  api: ExportApi | undefined
  session: SourceEditorLanguageServiceSession | null
  canExport: boolean
}): { api: ExportApi; session: SourceEditorLanguageServiceSession } {
  if (!api || !session) {
    throw new Error('Tinymist export is unavailable')
  }
  if (!canExport) {
    throw new Error('Choose a main Typst file before exporting')
  }
  return { api, session }
}
