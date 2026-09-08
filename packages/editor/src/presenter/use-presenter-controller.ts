import { invokeCancellableHostRequest } from '@tylina/editor-host/request-cancellation'
import type { PresenterControl, PresenterControlState } from '@tylina/editor-host/presenter-control'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import type { AppLocale } from '@tylina/editor-host/locale'
import type {
  PresenterCommand,
  PresenterDeck,
  PresenterState
} from '@tylina/editor-host/presenter'
import type { ExportApi } from '@tylina/editor-host/export'
import { createWorkspacePathBasename, createWorkspacePathKey } from '@tylina/editor-host/workspace-path'
import {
  createWorkspaceProviderInput,
  type EditorState
} from '../editor/state'
import { projectWorkspaceSourceSnapshot } from '../editor/source-repository/editor-state-projection'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import type { SourceEditorLanguageServiceSession } from '../source-editor/language-service/session'
import { normalizeTinymistExportResponse } from '../export/execution'
import { createPdfpcNotesByPageIndex } from './pdfpc'

export type PresenterControllerStage = 'idle' | 'user-action-required' | 'preparing' | 'active' | 'error'

export interface PresenterControllerState {
  stage: PresenterControllerStage
  deck: PresenterDeck | null
  presenterState: PresenterState | null
  error: string | null
}

export interface PresenterController extends PresenterControllerState {
  control: PresenterControl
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
  const [controllerState, setRenderedState] = useState<PresenterControllerState>({
    stage: 'idle',
    deck: null,
    presenterState: null,
    error: null
  })
  const stateRef = useRef(controllerState)
  const operationIdRef = useRef<string | null>(null)
  const initialPageRef = useRef(0)
  const setControllerState = useCallback((next: PresenterControllerState | ((state: PresenterControllerState) => PresenterControllerState)) => {
    const state = typeof next === 'function' ? next(stateRef.current) : next
    stateRef.current = state
    setRenderedState(state)
  }, [])
  const requestRef = useRef(0)
  const preparingRef = useRef(false)
  const preparationAbortRef = useRef<AbortController | null>(null)
  const preparationRef = useRef<{ cancel(): void } | null>(null)
  const presenterStateRef = useRef<PresenterState | null>(null)

  const endSession = useCallback(async (error: string | null = null, startedSession?: PresenterState) => {
    const requestId = ++requestRef.current
    const session = startedSession ?? presenterStateRef.current
    const preparation = preparationRef.current
    const controller = preparationAbortRef.current
    preparationAbortRef.current = null
    controller?.abort()
    preparingRef.current = false
    presenterStateRef.current = null
    preparationRef.current = null
    setControllerState({ stage: error ? 'error' : 'idle', deck: null, presenterState: null, error })
    preparation?.cancel()
    if (api && session) await api.stop(session.sessionId).catch((failure: unknown) => {
      if (requestRef.current !== requestId) return
      presenterStateRef.current = session
      setControllerState({ stage: 'error', deck: null, presenterState: null,
        error: failure instanceof Error ? failure.message : 'The audience could not close.' })
    })
  }, [api])
  const rootPath = createWorkspacePathKey(editorStateRef.current.workspace.rootPath)
  const mainFilePath = createWorkspacePathKey(editorStateRef.current.workspace.mainFilePath)
  // A presentation belongs to the captured workspace/main, not to the lifetime of the shared React shell.
  useLayoutEffect(() => () => { void endSession() }, [endSession, rootPath, mainFilePath])

  const start = useCallback(async (initialPage = stateRef.current.stage === 'user-action-required' ? initialPageRef.current : 0): Promise<void> => {
    if (preparingRef.current || stateRef.current.stage === 'active') return
    if (stateRef.current.stage !== 'user-action-required') operationIdRef.current = crypto.randomUUID()
    initialPageRef.current = initialPage
    presenterStateRef.current = null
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
    const controller = new AbortController()
    preparationAbortRef.current = controller
    const { signal } = controller
    let preparation: { cancel(): void } | undefined
    let startedSession: PresenterState | undefined
    try {
      preparation = api.prepare?.()
      preparationRef.current = preparation ?? null
      const pagesPromise = invokeCancellableHostRequest(signal,
        (requestId) => documentIntelligence.compileToSvgPages({ workspace, requestId }),
        (requestId) => documentIntelligence.cancelRequest(requestId))
      const notesPromise = loadPresenterNotes({
        exportApi,
        languageServiceSession,
        workspace, signal
      }).catch(() => {
        signal.throwIfAborted()
        // A document without optional PDFPC metadata can still be presented.
        return new Map<number, string>()
      })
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
      startedSession = presenterState
      if (requestRef.current !== requestId) {
        await api.stop(presenterState.sessionId)
        return
      }
      presenterStateRef.current = presenterState
      const requestedPage = Math.min(
        Math.max(0, Math.floor(initialPage)),
        pages.length - 1
      )
      const activePresenterState = requestedPage === 0
        ? presenterState
        : await api.command({
            sessionId: presenterState.sessionId,
            command: { kind: 'jump', page: requestedPage }
          })
      if (!activePresenterState) throw new Error('The audience session ended while starting the presentation.')
      if (requestRef.current !== requestId) {
        await api.stop(activePresenterState.sessionId)
        return
      }
      presenterStateRef.current = activePresenterState
      setControllerState({
        stage: 'active', deck, presenterState: activePresenterState, error: null
      })
    } catch (error) {
      if (requestRef.current !== requestId) return
      await endSession(error instanceof Error ? error.message : 'Presenter could not start.', startedSession)
    } finally {
      controller.abort()
      if (preparationAbortRef.current === controller) preparationAbortRef.current = null
      if (requestRef.current === requestId) preparingRef.current = false
      if (preparationRef.current === preparation) preparationRef.current = null
      preparation?.cancel()
    }
  }, [
    api,
    documentIntelligence,
    editorStateRef,
    endSession,
    exportApi,
    hasTransientEditor,
    languageServiceSession,
    locale,
    sourceRepository
  ])

  useEffect(() => api?.onShow(() => void start()), [api, start])

  useEffect(() => api?.onError?.((error) => endSession(error)), [api, endSession])

  useEffect(() => {
    if (!api) return
    return api.onState((presenterState) => {
      if (!presenterState) {
        requestRef.current += 1
        preparationAbortRef.current?.abort()
        preparationAbortRef.current = null
        preparationRef.current?.cancel()
        preparationRef.current = null
        preparingRef.current = false
        presenterStateRef.current = null
        setControllerState((current) => current.stage === 'active' || current.stage === 'preparing'
          ? { stage: 'idle', deck: null, presenterState: null, error: null }
          : current)
        return
      }
      if (!preparingRef.current && !presenterStateRef.current) return
      if (presenterStateRef.current && presenterStateRef.current.sessionId !== presenterState.sessionId) return
      presenterStateRef.current = presenterState
      setControllerState((current) => current.deck
        ? { ...current, stage: 'active', presenterState }
        : current)
    })
  }, [api])

  const inspect = (): PresenterControlState => {
    const state = stateRef.current, active = state.stage === 'active' ? state.presenterState : null
    const stage = api ? state.stage : 'unavailable'
    return { stage, operationId: stage === 'idle' || stage === 'unavailable' ? null : operationIdRef.current,
      page: active ? active.currentPage + 1 : null, pageCount: active?.pageCount ?? null,
      audienceFullscreen: active?.audienceFullscreen ?? null, message: state.error?.slice(0, 8192) ??
        (stage === 'user-action-required' ? 'Click Start presentation in Tylina to open the audience window.' : null) }
  }
  const navigate = async (command: PresenterCommand) => {
    const presenterState = presenterStateRef.current
    if (!api || !presenterState) return
    const requestId = requestRef.current
    try {
      const state = await api.command({ sessionId: presenterState.sessionId, command })
      if (!state && requestRef.current === requestId && presenterStateRef.current?.sessionId === presenterState.sessionId) await endSession()
    } catch (error) {
      if (requestRef.current !== requestId || presenterStateRef.current?.sessionId !== presenterState.sessionId) return
      await endSession(error instanceof Error ? error.message : 'Presenter navigation failed.')
    }
  }
  const control: PresenterControl = async (request, signal) => {
    signal?.throwIfAborted()
    if (request.action === 'state') return inspect()
    if (!api) throw new Error('Presenter is unavailable in this host')
    if (request.action === 'start') {
      if (['active', 'preparing', 'user-action-required'].includes(stateRef.current.stage)) return inspect()
      if (hasTransientEditor()) throw new Error('Finish the active composition or temporary editor before presenting')
      if (api.requiresUserActivation) {
        operationIdRef.current = crypto.randomUUID()
        initialPageRef.current = (request.page ?? 1) - 1
        setControllerState({ stage: 'user-action-required', deck: null, presenterState: null, error: null })
      } else void start((request.page ?? 1) - 1)
      return inspect()
    }
    if (stateRef.current.stage === 'idle' || request.operationId !== operationIdRef.current) throw new Error('The presentation changed; read presenter state before acting')
    if (request.action === 'stop') await endSession()
    else {
      if (stateRef.current.stage !== 'active') throw new Error('The presentation is not active')
      await navigate({ kind: 'jump', page: request.page - 1 })
    }
    signal?.throwIfAborted()
    if (request.operationId !== operationIdRef.current) throw new Error('The presentation changed while applying the command')
    return inspect()
  }
  return {
    ...controllerState, control, start,
    closeError() { void endSession() },
    command(command) { void navigate(command) },
    stop() { void endSession() }
  }
}

async function loadPresenterNotes({
  exportApi,
  languageServiceSession,
  workspace,
  signal
}: {
  exportApi: ExportApi | undefined
  languageServiceSession: SourceEditorLanguageServiceSession
  workspace: EditorState['workspace']
  signal: AbortSignal
}): Promise<Map<number, string>> {
  signal.throwIfAborted()
  const exportWorkspace = exportApi
    ? await exportApi.resolveWorkspace({ workspace })
    : workspace
  signal.throwIfAborted()
  const response = normalizeTinymistExportResponse(
    await languageServiceSession.exportDocument({
      workspace: exportWorkspace, signal,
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
