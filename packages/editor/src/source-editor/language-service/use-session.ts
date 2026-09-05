import { useEffect, useRef, useState } from 'react'

import type { SourceEditorLanguageServiceApi } from '@tylina/editor-host/source-editor-language-service'
import type { SourceLensLanguageContext } from '../../source-lens/language-context'
import {
  createWorkspaceProviderInput,
  type EditorState,
  type SourcePaneState
} from '../../editor/state'
import {
  createSourceEditorLanguageServiceSession,
  type SourceEditorLanguageServiceSession
} from './session'
import type { SourceEditorDiagnosticMarker } from './bridge'
import type { TinymistCompileStatus } from './compile-status'

export interface SourceEditorLanguageServiceSyncState {
  diagnosticMarkers: SourceEditorDiagnosticMarker[]
  compileStatus: TinymistCompileStatus | null
  session: SourceEditorLanguageServiceSession | null
  syncedDocument: {
    uri: string
    version: number
  } | null
}

export function useSourceEditorLanguageServiceSession({
  api,
  editorState,
  transientSourceLanguageContext,
  sourcePaneState,
  isWorkspaceSessionReady,
  isBrowsingWorkspaceWithoutMain
}: {
  api: SourceEditorLanguageServiceApi | undefined
  editorState: EditorState
  transientSourceLanguageContext: SourceLensLanguageContext | null
  sourcePaneState: SourcePaneState
  isWorkspaceSessionReady: boolean
  isBrowsingWorkspaceWithoutMain: boolean
}): SourceEditorLanguageServiceSyncState {
  const [diagnosticMarkers, setDiagnosticMarkers] = useState<
    SourceEditorDiagnosticMarker[]
  >([])
  const [compileStatus, setCompileStatus] = useState<TinymistCompileStatus | null>(null)
  const [session, setSession] =
    useState<SourceEditorLanguageServiceSession | null>(null)
  const [syncedDocument, setSyncedDocument] = useState<{
    uri: string
    version: number
  } | null>(null)
  const sessionRef = useRef<SourceEditorLanguageServiceSession | null>(null)
  const syncedDocumentRef = useRef<{ uri: string; version: number } | null>(null)

  useEffect(() => {
    if (!api || !isWorkspaceSessionReady) {
      return
    }

    const nextSession = createSourceEditorLanguageServiceSession({
      api,
      onDiagnosticMarkers: setDiagnosticMarkers,
      onCompileStatus: setCompileStatus
    })
    sessionRef.current = nextSession
    setSession(nextSession)

    return () => {
      syncedDocumentRef.current = null
      setSyncedDocument(null)
      if (sessionRef.current === nextSession) {
        sessionRef.current = null
        setSession(null)
      }
      setDiagnosticMarkers([])
      setCompileStatus(null)
      nextSession.dispose()
    }
  }, [api, isWorkspaceSessionReady])

  useEffect(() => {
    setCompileStatus(null)
  }, [editorState.workspace.rootPath, editorState.workspace.mainFilePath])

  useEffect(() => {
    const currentSession = sessionRef.current
    if (!isWorkspaceSessionReady || !currentSession) {
      return
    }

    if (
      !transientSourceLanguageContext &&
      (
        editorState.activeEditingSurface === 'document' ||
        isBrowsingWorkspaceWithoutMain ||
        sourcePaneState.document.languageId !== 'typst'
      )
    ) {
      const currentSyncedDocument = syncedDocumentRef.current
      if (currentSyncedDocument) {
        syncedDocumentRef.current = null
        setSyncedDocument(null)
        setDiagnosticMarkers([])
        void sessionRef.current?.closeWorkspaceDocuments().catch(() => undefined)
      }
      return
    }

    const document = transientSourceLanguageContext?.document ?? sourcePaneState.document
    let cancelled = false

    const syncSourceEditorDocument = async (): Promise<void> => {
      try {
        await currentSession.syncDocument({
          workspace: createWorkspaceProviderInput(editorState.workspace),
          document
        })
        if (!cancelled) {
          const nextSyncedDocument = { uri: document.uri, version: document.version }
          syncedDocumentRef.current = nextSyncedDocument
          setSyncedDocument(nextSyncedDocument)
        }
      } catch (error) {
        if (!cancelled) {
          syncedDocumentRef.current = null
          setSyncedDocument(null)
        }
        console.error('Source editor LSP sync failed', error)
      }
    }

    void syncSourceEditorDocument()

    return () => {
      cancelled = true
    }
  }, [
    editorState.activeEditingSurface,
    editorState.mode,
    editorState.workspace,
    isWorkspaceSessionReady,
    isBrowsingWorkspaceWithoutMain,
    api,
    transientSourceLanguageContext?.document.uri,
    transientSourceLanguageContext?.document.version,
    transientSourceLanguageContext?.document.text,
    sourcePaneState.document.uri,
    sourcePaneState.document.version,
    sourcePaneState.document.text
  ])

  return {
    diagnosticMarkers,
    compileStatus,
    session,
    syncedDocument
  }
}
