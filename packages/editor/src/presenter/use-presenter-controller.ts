import { useCallback, useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import type { AppLocale } from '@tylina/editor-host/locale'
import type {
  PresenterCommand,
  PresenterDeck,
  PresenterState
} from '@tylina/editor-host/presenter'
import type { ExportApi } from '@tylina/editor-host/export'
import { createWorkspacePathBasename } from '@tylina/editor-host/workspace-path'
import {
  createWorkspaceProviderInput,
  type EditorState
} from '../editor/state'
import { projectWorkspaceSourceSnapshot } from '../editor/source-repository/editor-state-projection'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import type { SourceEditorLanguageServiceSession } from '../source-editor/language-service/session'
import { normalizeTinymistExportResponse } from '../export/execution'
import { createPdfpcNotesByPageIndex } from './pdfpc'

export type PresenterControllerStage = 'idle' | 'preparing' | 'active' | 'error'

export interface PresenterControllerState {
  stage: PresenterControllerStage
  deck: PresenterDeck | null
  presenterState: PresenterState | null
  error: string | null
}

export interface PresenterController extends PresenterControllerState {
  start(initialPage?: number): Promise<void>
  closeError(): void
  command(command: PresenterCommand): void
  stop(): void
}

export function usePresenterController({
  api,
  exportApi,
  documentIntelligence,
  languageServiceSession,
  editorStateRef,
  sourceRepository,
  hasTransientEditor,
  locale
}: {
  api: TylinaApi['presenter'] | undefined
  exportApi: ExportApi | undefined
  documentIntelligence: TylinaApi['documentIntelligence'] | undefined
  languageServiceSession: SourceEditorLanguageServiceSession | null
  editorStateRef: RefObject<EditorState>
  sourceRepository(): MonacoWorkspaceSourceRepository
  hasTransientEditor(): boolean
  locale: AppLocale
}): PresenterController {
  const [controllerState, setControllerState] = useState<PresenterControllerState>({
    stage: 'idle',
    deck: null,
    presenterState: null,
    error: null
  })
  const requestRef = useRef(0)
  const preparingRef = useRef(false)
  const preparationRef = useRef<{ cancel(): void } | null>(null)
  const presenterStateRef = useRef<PresenterState | null>(null)
  presenterStateRef.current = controllerState.presenterState

  const start = useCallback(async (initialPage = 0): Promise<void> => {
    if (preparingRef.current || presenterStateRef.current) return
    const requestId = ++requestRef.current
    if (!api || !documentIntelligence || !languageServiceSession) {
      setControllerState({
        stage: 'error', deck: null, presenterState: null,
        error: 'Tinymist presenter support is not ready.'
      })
      return
    }
    if (hasTransientEditor()) {
      setControllerState({
        stage: 'error', deck: null, presenterState: null,
        error: 'Finish the current composition or Source Lens before presenting.'
      })
      return
    }
    const snapshot = sourceRepository().getSnapshot()
    const workspace = createWorkspaceProviderInput(
      projectWorkspaceSourceSnapshot(editorStateRef.current, snapshot).workspace
    )
    if (!workspace.mainFilePath.endsWith('.typ')) {
      setControllerState({
        stage: 'error', deck: null, presenterState: null,
        error: 'Choose a main Typst file before presenting.'
      })
      return
    }
    setControllerState({
      stage: 'preparing', deck: null, presenterState: null, error: null
    })
    preparingRef.current = true
    let preparation: { cancel(): void } | undefined
    try {
      preparation = api.prepare?.()
      preparationRef.current = preparation ?? null
      const pagesPromise = documentIntelligence.compileToSvgPages({ workspace })
      const notesPromise = loadPresenterNotes({
        exportApi,
        languageServiceSession,
        workspace
      }).catch(() => new Map<number, string>())
      const [compiledPages, notes] = await Promise.all([pagesPromise, notesPromise])
      if (requestRef.current !== requestId) return
      const pages = [...compiledPages]
        .sort((left, right) => left.pageIndex - right.pageIndex)
        .map(({ pageIndex, pageSize, svg }) => ({ pageIndex, pageSize, svg }))
      if (pages.length === 0) throw new Error('The document produced no pages.')
      const deck: PresenterDeck = {
        title: createWorkspacePathBasename(workspace.mainFilePath) || 'Presentation',
        locale,
        pages,
        notesByPageIndex: Object.fromEntries(notes)
      }
      const presenterState = await api.start(deck)
      if (requestRef.current !== requestId) {
        await api.stop(presenterState.sessionId)
        return
      }
      const requestedPage = Math.min(
        Math.max(0, Math.floor(initialPage)),
        pages.length - 1
      )
      const activePresenterState = requestedPage === 0
        ? presenterState
        : await api.command({
            sessionId: presenterState.sessionId,
            command: { kind: 'jump', page: requestedPage }
          }) ?? presenterState
      if (requestRef.current !== requestId) {
        await api.stop(activePresenterState.sessionId)
        return
      }
      setControllerState({
        stage: 'active', deck, presenterState: activePresenterState, error: null
      })
    } catch (error) {
      if (requestRef.current !== requestId) return
      setControllerState({
        stage: 'error', deck: null, presenterState: null,
        error: error instanceof Error ? error.message : 'Presenter could not start.'
      })
    } finally {
      if (requestRef.current === requestId) preparingRef.current = false
      if (preparationRef.current === preparation) preparationRef.current = null
      preparation?.cancel()
    }
  }, [
    api,
    documentIntelligence,
    editorStateRef,
    exportApi,
    hasTransientEditor,
    languageServiceSession,
    locale,
    sourceRepository
  ])

  useEffect(() => api?.onShow(() => void start()), [api, start])

  useEffect(() => api?.onError?.((error) => {
    requestRef.current += 1
    preparingRef.current = false
    setControllerState({ stage: 'error', deck: null, presenterState: null, error })
    preparationRef.current?.cancel()
    preparationRef.current = null
    const session = presenterStateRef.current
    presenterStateRef.current = null
    if (session) void api.stop(session.sessionId)
  }), [api])

  useEffect(() => {
    if (!api) return
    return api.onState((presenterState) => {
      if (!presenterState) {
        requestRef.current += 1
        preparingRef.current = false
        presenterStateRef.current = null
        setControllerState((current) => current.stage === 'active' || current.stage === 'preparing'
          ? { stage: 'idle', deck: null, presenterState: null, error: null }
          : current)
        return
      }
      presenterStateRef.current = presenterState
      setControllerState((current) => current.deck
        ? { ...current, stage: 'active', presenterState }
        : current)
    })
  }, [api])

  useEffect(() => () => {
    requestRef.current += 1
    preparingRef.current = false
    preparationRef.current?.cancel()
    const session = presenterStateRef.current
    if (session) void api?.stop(session.sessionId)
  }, [api])

  return {
    ...controllerState,
    start,
    closeError() {
      requestRef.current += 1
      setControllerState({ stage: 'idle', deck: null, presenterState: null, error: null })
    },
    command(command) {
      const presenterState = presenterStateRef.current
      if (!api || !presenterState) return
      void api.command({ sessionId: presenterState.sessionId, command })
    },
    stop() {
      const presenterState = presenterStateRef.current
      requestRef.current += 1
      preparingRef.current = false
      preparationRef.current?.cancel()
      preparationRef.current = null
      if (api && presenterState) void api.stop(presenterState.sessionId)
      setControllerState({ stage: 'idle', deck: null, presenterState: null, error: null })
    }
  }
}

async function loadPresenterNotes({
  exportApi,
  languageServiceSession,
  workspace
}: {
  exportApi: ExportApi | undefined
  languageServiceSession: SourceEditorLanguageServiceSession
  workspace: EditorState['workspace']
}): Promise<Map<number, string>> {
  const exportWorkspace = exportApi
    ? await exportApi.resolveWorkspace({ workspace })
    : workspace
  const response = normalizeTinymistExportResponse(
    await languageServiceSession.exportDocument({
      workspace: exportWorkspace,
      command: 'tinymist.exportQuery',
      options: {
        format: 'json',
        outputExtension: 'pdfpc',
        selector: '<pdfpc-file>',
        field: 'value',
        one: true,
        pretty: false
      }
    })
  )
  const data = 'items' in response ? response.items[0]?.data : response.data
  return data ? createPdfpcNotesByPageIndex(decodeBase64Text(data)) : new Map()
}

function decodeBase64Text(value: string): string {
  const binary = globalThis.atob(value)
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}
