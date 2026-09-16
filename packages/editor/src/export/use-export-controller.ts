import { useEffect, useMemo, useRef, useState } from 'react'
import {
  compilerFeaturesKey,
  type RenderedPageMetadata,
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
  type ExportDocumentIntelligence,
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
  documentIntelligence,
  renderedPages = []
}: {
  api: ExportApi | undefined
  session: SourceEditorLanguageServiceSession | null
  getWorkspace(): WorkspaceState
  canExport: boolean
  documentIntelligence?: ExportDocumentIntelligenceProvider
  renderedPages?: readonly RenderedPageMetadata[]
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
  const quickPptxAvailableRef = useRef(false)
  const noticeTimerRef = useRef<number | null>(null)
  const exportIntelligence = useMemo(
    () => documentIntelligence
      ? createExportDocumentIntelligence(documentIntelligence)
      : undefined,
    [documentIntelligence]
  )
  const quickPptxAvailable = Boolean(exportIntelligence) &&
    canExport && isQuickPptxEligible(renderedPages)
  getWorkspaceRef.current = getWorkspace
  canExportRef.current = canExport
  quickPptxAvailableRef.current = quickPptxAvailable

  useEffect(() => {
    return () => api?.setQuickPptxAvailable?.(false)
  }, [api])

  useEffect(() => {
    api?.setQuickPptxAvailable?.(quickPptxAvailable)
  }, [api, quickPptxAvailable])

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
    const disposeQuickPptx = api.onQuickPptx?.(() => {
      if (!quickPptxAvailableRef.current || !session || !exportIntelligence) {
        showNotice({ kind: 'error', message: 'Open a landscape Typst document before exporting PPTX' })
        return
      }
      void runQuickPptx({
        api,
        session,
        workspace: getWorkspaceRef.current(),
        documentIntelligence: exportIntelligence,
        showNotice
      })
    }) ?? (() => undefined)
    const disposeShowTool = api.onShowTool(() => {
      if (!canExportRef.current || !session) {
        showNotice({ kind: 'error', message: 'Choose a main Typst file before exporting' })
        return
      }
      setIsExportToolOpen(true)
    })
    return () => {
      disposeQuickPdf()
      disposeQuickPptx()
      disposeShowTool()
    }
  }, [api, exportIntelligence, session])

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
        documentIntelligence: exportIntelligence,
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
        documentIntelligence: exportIntelligence,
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

export function isQuickPptxEligible(pages: readonly RenderedPageMetadata[]): boolean {
  return pages.length > 0 && pages.every(({ pageSize }) =>
    Number.isFinite(pageSize.width) &&
    Number.isFinite(pageSize.height) &&
    pageSize.width > pageSize.height &&
    pageSize.height > 0
  )
}

export function createExportDocumentIntelligence(
  provider: ExportDocumentIntelligenceProvider
): ExportDocumentIntelligence {
  interface CacheEntry {
    key: string
    requestId: string
    promise: ReturnType<PresentationModelCompiler['compilePresentationModel']>
    consumers: Set<symbol>
    settled: boolean
  }
  let cached: CacheEntry | null = null
  let requestSerial = 0
  const intelligence: ExportDocumentIntelligence = {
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
    },
    evaluateExpression(request, signal) {
      signal?.throwIfAborted()
      const requestId = `export-eval-${Date.now().toString(36)}-${++requestSerial}`
      const promise = provider.evaluateExpression({ ...request, requestId })
      return observeProviderPromise(promise, signal, () => {
        void provider.cancelRequest?.(requestId).catch(() => undefined)
      })
    }
  }
  return intelligence
}

export interface ExportDocumentIntelligenceProvider {
  compilePresentationModel(request: {
    workspace: WorkspaceState
    requestId?: string
  }): ReturnType<PresentationModelCompiler['compilePresentationModel']>
  evaluateExpression(request: {
    workspace: WorkspaceState
    expression: string
    requestId?: string
  }): ReturnType<NonNullable<ExportDocumentIntelligence['evaluateExpression']>>
  cancelRequest?(requestId: string): Promise<void>
}

function observeProviderPromise<T>(
  promise: Promise<T>,
  signal: AbortSignal | undefined,
  onAbort: () => void
): Promise<T> {
  signal?.throwIfAborted()
  return new Promise<T>((resolve, reject) => {
    let finished = false
    const finish = (error: unknown, value?: T) => {
      if (finished) return
      finished = true
      signal?.removeEventListener('abort', abort)
      if (error) reject(error)
      else resolve(value as T)
    }
    const abort = () => {
      finish(signal?.reason ?? new DOMException('Export preview cancelled', 'AbortError'))
      onAbort()
    }
    signal?.addEventListener('abort', abort, { once: true })
    void promise.then(
      (value) => finish(null, value),
      (error) => finish(error)
    )
  })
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

async function runQuickPptx({
  api,
  session,
  workspace,
  documentIntelligence,
  showNotice
}: {
  api: ExportApi
  session: SourceEditorLanguageServiceSession
  workspace: WorkspaceState
  documentIntelligence: PresentationModelCompiler
  showNotice: (notice: Exclude<QuickExportNoticeState, null>) => void
}): Promise<void> {
  showNotice({ kind: 'running', message: 'Exporting PPTX' })
  try {
    await executeExport({
      api,
      session,
      workspace,
      settings: createDefaultExportSettings('pptx-editable'),
      destination: null,
      reveal: true,
      documentIntelligence
    })
    showNotice({ kind: 'success', message: 'PPTX exported' })
  } catch (error) {
    showNotice({
      kind: 'error',
      message: error instanceof Error ? error.message : 'PPTX export failed'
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
