import { useEffect, useRef, useState } from 'react'
import type { WorkspaceState } from '@tylina/document-intelligence'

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
  type ExportPreview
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
  canExport
}: {
  api: ExportApi | undefined
  session: SourceEditorLanguageServiceSession | null
  getWorkspace(): WorkspaceState
  canExport: boolean
}): {
  isExportToolOpen: boolean
  quickExportNotice: QuickExportNoticeState
  closeExportTool(): void
  chooseDestination(settings: ExportSettings): Promise<ExportDestination | null>
  previewExport(settings: ExportSettings): Promise<ExportPreview>
  runExport(
    settings: ExportSettings,
    destination: ExportDestination | null,
    reveal: boolean
  ): Promise<WriteExportResultResponse>
} {
  const [isExportToolOpen, setIsExportToolOpen] = useState(false)
  const [quickExportNotice, setQuickExportNotice] = useState<QuickExportNoticeState>(null)
  const getWorkspaceRef = useRef(getWorkspace)
  const canExportRef = useRef(canExport)
  const noticeTimerRef = useRef<number | null>(null)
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
    async previewExport(settings) {
      const ready = requireExportDependencies({ api, session, canExport })
      return executeExportPreview({
        api: ready.api,
        session: ready.session,
        workspace: getWorkspaceRef.current(),
        settings
      })
    },
    async runExport(settings, destination, reveal) {
      const ready = requireExportDependencies({ api, session, canExport })
      return executeExport({
        api: ready.api,
        session: ready.session,
        workspace: getWorkspaceRef.current(),
        settings,
        destination,
        reveal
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
