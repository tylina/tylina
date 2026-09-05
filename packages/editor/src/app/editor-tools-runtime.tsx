import { useEffect, useRef, useState, type JSX } from 'react'
import type { WorkspaceState } from '@tylina/document-intelligence'

import type { EditorToolsApi } from '@tylina/editor-host/editor-tools'
import type { WorkspaceImportFilesRequest } from '@tylina/editor-host/workspace-persistence'
import { createWorkspacePathChild } from '@tylina/editor-host/workspace-path'
import type {
  ApplicationUpdateApi,
  ApplicationUpdateRelease
} from '@tylina/editor-host/application-update'
import { AboutModal } from '../about/ui'
import { ApplicationUpdateNotice } from '../application-update/ui'
import { FontBrowserModal } from '../fonts/ui'
import type { useFontPreambleController } from '../fonts/use-font-preamble-controller'
import { ProfilingModal } from '../profiling/ui'
import type { TinymistCompileStatus } from '../source-editor/language-service/compile-status'
import type { SourceEditorLanguageServiceSession } from '../source-editor/language-service/session'
import type { SourceEditorDocument } from '../source-editor/model'
import { useDocumentStatisticsSessionStartedAt } from '../statistics/session'
import { DocumentStatisticsModal } from '../statistics/ui'

export function ConnectedEditorToolsRuntime({
  api,
  updateApi,
  session,
  workspace,
  document,
  compileStatus,
  fontPreamble,
  onImportFontFiles,
  onLocateWorkspaceFile,
  onCopy
}: {
  api: EditorToolsApi | undefined
  updateApi?: ApplicationUpdateApi
  session: SourceEditorLanguageServiceSession | null
  workspace: WorkspaceState
  document: SourceEditorDocument
  compileStatus: TinymistCompileStatus | null
  fontPreamble: Pick<
    ReturnType<typeof useFontPreambleController>,
    'browserOpenRequestId' | 'insert' | 'successfulInsertionCount' | 'toolState'
  >
  onImportFontFiles?(request: WorkspaceImportFilesRequest): Promise<boolean>
  onLocateWorkspaceFile?(path: string): void
  onCopy(text: string): void
}): JSX.Element {
  const [isFontBrowserOpen, setIsFontBrowserOpen] = useState(false)
  const [isProfilingOpen, setIsProfilingOpen] = useState(false)
  const [isStatisticsOpen, setIsStatisticsOpen] = useState(false)
  const [aboutVersion, setAboutVersion] = useState<string | null>(null)
  const [availableUpdate, setAvailableUpdate] =
    useState<ApplicationUpdateRelease | null>(null)
  const handledFontBrowserOpenRequestIdRef = useRef(
    fontPreamble.browserOpenRequestId
  )
  const statisticsSessionStartedAt = useDocumentStatisticsSessionStartedAt(
    workspace.rootPath,
    workspace.mainFilePath
  )

  useEffect(() => {
    if (!api) return
    const stopFonts = api.onShowFonts(() => setIsFontBrowserOpen(true))
    const stopProfiling = api.onShowProfiling?.(() => setIsProfilingOpen(true))
    const stopStatistics = api.onShowStatistics(() => setIsStatisticsOpen(true))
    const stopAbout = api.onShowAbout((payload) => setAboutVersion(payload.version))
    return () => {
      stopFonts()
      stopProfiling?.()
      stopStatistics()
      stopAbout()
    }
  }, [api])

  useEffect(() => {
    if (!updateApi) return
    return updateApi.onAvailable(setAvailableUpdate)
  }, [updateApi])

  useEffect(() => {
    if (
      handledFontBrowserOpenRequestIdRef.current ===
      fontPreamble.browserOpenRequestId
    ) {
      return
    }
    handledFontBrowserOpenRequestIdRef.current =
      fontPreamble.browserOpenRequestId
    setIsFontBrowserOpen(true)
  }, [fontPreamble.browserOpenRequestId])

  return (
    <>
      <FontBrowserModal
        isOpen={isFontBrowserOpen}
        session={session}
        workspace={workspace}
        document={document}
        preambleInsertionState={fontPreamble.toolState}
        successfulPreambleInsertionCount={fontPreamble.successfulInsertionCount}
        onClose={() => setIsFontBrowserOpen(false)}
        onCopy={onCopy}
        onInsertPreamble={fontPreamble.insert}
        onImportFiles={onImportFontFiles ? (files) => onImportFontFiles({
          files, resourceKind: 'font', rootPath: workspace.rootPath, currentMainFilePath: workspace.mainFilePath,
          targetParentPath: createWorkspacePathChild({ rootPath: workspace.rootPath, relativePath: 'fonts' })
        }) : undefined}
        onLocateFile={onLocateWorkspaceFile ? (path) => {
          setIsFontBrowserOpen(false)
          onLocateWorkspaceFile(path)
        } : undefined}
      />
      <ProfilingModal
        isOpen={isProfilingOpen}
        session={session}
        workspace={workspace}
        document={document}
        loadTraceUrl={api?.loadProfilingTrace ?? rejectUnavailableTraceTransport}
        onClose={() => setIsProfilingOpen(false)}
      />
      <DocumentStatisticsModal
        isOpen={isStatisticsOpen}
        session={session}
        workspace={workspace}
        document={document}
        source={document.text}
        compileStatus={compileStatus}
        sessionStartedAt={statisticsSessionStartedAt}
        onClose={() => setIsStatisticsOpen(false)}
      />
      <AboutModal
        version={aboutVersion}
        updateApi={updateApi}
        onClose={() => setAboutVersion(null)}
      />
      {updateApi && availableUpdate ? (
        <ApplicationUpdateNotice
          api={updateApi}
          release={availableUpdate}
          onDismiss={() => setAvailableUpdate(null)}
        />
      ) : null}
    </>
  )
}

function rejectUnavailableTraceTransport(): Promise<ArrayBuffer> {
  return Promise.reject(new Error('Desktop profiling trace transport is unavailable'))
}
