import { useCallback, useEffect, useRef, useState } from 'react'
import type { Dispatch, RefObject, SetStateAction } from 'react'

import {
  createSourcePaneState,
  createWorkspaceProviderInput,
  type EditorState,
  type SourceSelection
} from '../editor/state'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import { projectWorkspaceSourceSnapshot } from '../editor/source-repository/editor-state-projection'
import type { WorkspaceSourceSnapshot } from '../editor/source-repository/types'
import { createCollapsedSourceRange } from '../editor/source-text'
import { queryDocumentScrollTargetRects } from '../document/scroll'
import type { SourceEditorLanguageServiceSession } from '../source-editor/language-service/session'
import type { SourceLensLanguageContext } from '../source-lens/language-context'
import {
  applyTextEditToActiveMonacoEditor,
  focusActiveMonacoEditor,
  readActiveMonacoCaretViewportRect,
  readActiveMonacoCommandSelection
} from '../source-editor/monaco/active-editor-command'
import type {
  SourceEditorCaretViewportRect,
  SourceEditorInsertionRequest
} from '../source-editor/model'
import { createSourceEditorDocument } from '../source-editor/model'
import type { TypstSyntaxMode } from '../source-editor/language-service/code-context'
import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import { createSymbolInsertionTarget } from './insertion-target'
import {
  advanceSymbolInsertionSession,
  isCurrentSymbolInsertionSession,
  isTransientSymbolInsertionSession,
  type CanonicalSymbolInsertionSession,
  type SymbolInsertionSession
} from './insertion-session'
import {
  loadTinymistSymbols,
  resolveTinymistSymbolInsertion,
  resolveTinymistSymbolInsertionMode,
  resolveTinymistSymbolInsertionText
} from './language-service'
import type { TypstSymbol } from './model'
import {
  createSymbolPaletteAnchorRect,
  type SymbolPaletteAnchorRect
} from './placement'

interface SymbolPaletteShowApi {
  onShow(handler: () => void): () => void
}

interface PendingSourceSymbolInsertion {
  id: number
  session: CanonicalSymbolInsertionSession
  insertionText: string
  expectedSource: string
  resolve(): void
  reject(error: Error): void
}

interface PrefetchedSymbolSyntaxMode {
  session: SymbolInsertionSession
  offset: number
  request: Promise<TypstSyntaxMode | null>
}

export function useSymbolPaletteController({
  api,
  hasActiveSourceLens,
  transientSourceLanguageContext,
  languageServiceSession,
  editorStateRef,
  setEditorState,
  sourceRepository,
  documentIntelligence
}: {
  api: SymbolPaletteShowApi | undefined
  hasActiveSourceLens: boolean
  transientSourceLanguageContext: SourceLensLanguageContext | null
  languageServiceSession: SourceEditorLanguageServiceSession | null
  editorStateRef: RefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  sourceRepository: () => MonacoWorkspaceSourceRepository
  documentIntelligence: Pick<TylinaApi['documentIntelligence'], 'prepareSourceEdit'> | undefined
}) {
  const [isOpen, setIsOpen] = useState(false)
  const [anchorRect, setAnchorRect] = useState<SymbolPaletteAnchorRect | null>(null)
  const [documentFocusRequest, setDocumentFocusRequest] = useState(0)
  const [sourceInsertionRequest, setSourceInsertionRequest] =
    useState<SourceEditorInsertionRequest | null>(null)
  const sourceInsertionRequestIdRef = useRef(0)
  const sourceSelectionRef = useRef<{
    filePath: string
    selection: SourceSelection
  } | null>(null)
  const sourceCaretViewportRectRef = useRef<SourceEditorCaretViewportRect | null>(null)
  const insertionSessionRef = useRef<SymbolInsertionSession | null>(null)
  const prefetchedSyntaxModeRef = useRef<PrefetchedSymbolSyntaxMode | null>(null)
  const pendingSourceInsertionRef = useRef<PendingSourceSymbolInsertion | null>(null)
  const transientSourceLanguageContextRef = useRef(transientSourceLanguageContext)
  const sourceRepositoryRef = useRef(sourceRepository)
  const documentIntelligenceRef = useRef(documentIntelligence)
  transientSourceLanguageContextRef.current = transientSourceLanguageContext
  sourceRepositoryRef.current = sourceRepository
  documentIntelligenceRef.current = documentIntelligence

  const loadSymbols = useCallback(() => {
    if (!languageServiceSession) {
      return Promise.reject(new Error('Tinymist is not ready'))
    }
    return loadTinymistSymbols({
      session: languageServiceSession,
      workspace: createWorkspaceProviderInput(editorStateRef.current.workspace)
    })
  }, [editorStateRef, languageServiceSession])

  const prefetchSyntaxMode = useCallback(({
    session,
    workspace,
    document,
    offset
  }: {
    session: SymbolInsertionSession
    workspace: EditorState['workspace']
    document: ReturnType<typeof createSourceEditorDocument>
    offset: number
  }): void => {
    if (!languageServiceSession) {
      prefetchedSyntaxModeRef.current = null
      return
    }
    prefetchedSyntaxModeRef.current = {
      session,
      offset,
      request: resolveTinymistSymbolInsertionMode({
        session: languageServiceSession,
        workspace,
        document,
        offset
      }).catch(() => null)
    }
  }, [languageServiceSession])
  const prefetchCanonicalSyntaxMode = useCallback(({
    session,
    state,
    snapshot
  }: {
    session: CanonicalSymbolInsertionSession
    state: EditorState
    snapshot: WorkspaceSourceSnapshot
  }): void => {
    const target = session.target
    if (!target) return
    const workspace = createSymbolInsertionWorkspace({
      state,
      snapshot,
      filePath: target.filePath
    })
    if (!workspace) return
    prefetchSyntaxMode({
      session,
      workspace,
      document: createSourceEditorDocument({
        workspace,
        filePath: target.filePath
      }),
      offset: target.startOffset
    })
  }, [prefetchSyntaxMode])

  const insertSymbol = useCallback(async (symbol: TypstSymbol) => {
    const state = editorStateRef.current
    const insertionSession = insertionSessionRef.current
    const repository = sourceRepositoryRef.current()
    const snapshot = repository.getSnapshot()
    if (!languageServiceSession) {
      throw new Error('Tinymist is not ready')
    }
    if (!isCurrentSymbolInsertionSession(insertionSession, snapshot)) {
      throw new Error('The document changed after opening the symbol palette')
    }
    if (isTransientSymbolInsertionSession(insertionSession)) {
      const context = transientSourceLanguageContextRef.current
      const activeTransientEditor = readActiveMonacoCommandSelection()
      if (
        !context ||
        context.sessionId !== insertionSession.transientSessionId ||
        activeTransientEditor?.surface !== insertionSession.activeSurface ||
        context.localText !== activeTransientEditor.value
      ) {
        throw new Error('The transient source editor changed after opening the symbol palette')
      }
      const localSelection = {
        start: activeTransientEditor.start,
        end: activeTransientEditor.end
      }
      const sourceSelection = context.toSourceSelection(localSelection)
      const syntaxMode = readPrefetchedSyntaxMode({
        prefetched: prefetchedSyntaxModeRef.current,
        session: insertionSession,
        offset: sourceSelection.start
      })
      const insertionText = await resolveTinymistSymbolInsertionText({
        session: languageServiceSession,
        workspace: createWorkspaceProviderInput(state.workspace),
        document: context.document,
        startOffset: sourceSelection.start,
        endOffset: sourceSelection.end,
        symbol,
        syntaxMode
      })
      const currentContext = transientSourceLanguageContextRef.current
      const currentActiveEditor = readActiveMonacoCommandSelection()
      if (
        insertionSessionRef.current !== insertionSession ||
        !currentContext ||
        currentContext.sessionId !== insertionSession.transientSessionId ||
        currentActiveEditor?.surface !== insertionSession.activeSurface ||
        currentActiveEditor.value !== activeTransientEditor.value ||
        currentActiveEditor.start !== activeTransientEditor.start ||
        currentActiveEditor.end !== activeTransientEditor.end ||
        currentContext.localText !== currentActiveEditor.value
      ) {
        throw new Error('The transient source editor changed while resolving the symbol insertion')
      }
      const result = applyTextEditToActiveMonacoEditor({
        surface: insertionSession.activeSurface,
        expectedValue: activeTransientEditor.value,
        selection: localSelection,
        text: insertionText,
        source: 'symbol-palette'
      })
      if (!result) {
        throw new Error('The transient source editor is not ready for the symbol insertion')
      }
      return
    }

    const canonicalSession = insertionSession

    const sourceEditPlanner = documentIntelligenceRef.current
    if (!sourceEditPlanner) {
      throw new Error('Tinymist is not ready')
    }
    const target = canonicalSession.target
    if (!target) {
      throw new Error('Choose an editable position before inserting a symbol')
    }
    if (!snapshot.files.has(target.filePath)) {
      throw new Error('The selected source file is not editable in this workspace')
    }

    const insertionState =
      state.workspace.rootPath === snapshot.rootPath &&
      state.workspace.sourceRevision === snapshot.sourceRevision
        ? state
        : projectWorkspaceSourceSnapshot(state, snapshot)

    const insertionText = await resolveTinymistSymbolInsertion({
      session: languageServiceSession,
      workspace: createWorkspaceProviderInput(insertionState.workspace),
      filePath: target.filePath,
      startOffset: target.startOffset,
      endOffset: target.endOffset,
      symbol,
      syntaxMode: readPrefetchedSyntaxMode({
        prefetched: prefetchedSyntaxModeRef.current,
        session: canonicalSession,
        offset: target.startOffset
      }),
      prepareSourceEdit: (request) => sourceEditPlanner.prepareSourceEdit(request)
    })
    const currentState = editorStateRef.current
    const currentSnapshot = repository.getSnapshot()
    if (
      insertionSessionRef.current !== insertionSession ||
      currentSnapshot.rootPath !== snapshot.rootPath ||
      currentSnapshot.revision !== snapshot.revision
    ) {
      throw new Error('The document changed while resolving the symbol insertion')
    }

    if (canonicalSession.activeSurface === 'source') {
      if (pendingSourceInsertionRef.current) {
        throw new Error('The previous symbol insertion is still being applied')
      }
      sourceInsertionRequestIdRef.current += 1
      const requestId = sourceInsertionRequestIdRef.current
      const originalSource = currentSnapshot.files.get(target.filePath)?.text.getText()
      if (originalSource === undefined) {
        throw new Error('The selected source file disappeared')
      }
      const expectedSource =
        originalSource.slice(0, target.startOffset) +
        insertionText +
        originalSource.slice(target.endOffset)
      await new Promise<void>((resolve, reject) => {
        pendingSourceInsertionRef.current = {
          id: requestId,
          session: canonicalSession,
          insertionText,
          expectedSource,
          resolve,
          reject
        }
        setSourceInsertionRequest({
          owner: 'symbol-palette',
          id: requestId,
          documentUri: createSourcePaneState(insertionState).document.uri,
          text: insertionText,
          selection: { start: target.startOffset, end: target.endOffset }
        })
      })
      return
    }

    if (
      !currentState.selectedSourceRange ||
      currentState.selectedSourceRange.filePath !== target.filePath ||
      currentState.selectedSourceRange.start.offset !== target.startOffset ||
      currentState.selectedSourceRange.end.offset !== target.endOffset
    ) {
      throw new Error('The Document insertion target changed while choosing a symbol')
    }
    const file = currentSnapshot.files.get(target.filePath)
    if (!file) {
      throw new Error('The source is not ready for an atomic symbol edit')
    }
    const result = repository.applyWorkspaceTextEdit({
      workspaceId: currentSnapshot.id,
      workspaceRevision: currentSnapshot.revision,
      label: 'Insert symbol',
      code: 'tylina.symbol.insert',
      files: [{
        filePath: target.filePath,
        fileVersion: file.version,
        edits: [{
          start: target.startOffset,
          end: target.endOffset,
          insert: insertionText
        }]
      }]
    })
    if (result.status !== 'applied') {
      throw new Error('The source is not ready for an atomic symbol edit')
    }
    const nextInsertionSession = advanceSymbolInsertionSession({
      session: canonicalSession,
      sourceRevision: result.snapshot.sourceRevision,
      insertionText
    })
    insertionSessionRef.current = nextInsertionSession
    const nextSource = result.snapshot.files.get(target.filePath)?.text.getText()
    if (nextSource === undefined) {
      throw new Error('The inserted symbol source disappeared')
    }
    prefetchCanonicalSyntaxMode({
      session: nextInsertionSession,
      state: currentState,
      snapshot: result.snapshot
    })
    const selectedSourceRange = createCollapsedSourceRange({
      source: nextSource,
      mainFilePath: target.filePath,
      offset: target.startOffset + insertionText.length
    })
    setEditorState((state) => ({
      ...projectWorkspaceSourceSnapshot(state, result.snapshot),
      sourceLensPreview: null,
      documentComposition: null,
      documentAnchor: null,
      compileError: null,
      selectedSourceRange,
      selectionLadderStack: [],
      selectedRenderedPositions: [],
      selectedRenderedSelectionBoxes: []
    }))
  }, [
    editorStateRef,
    languageServiceSession,
    prefetchCanonicalSyntaxMode,
    setEditorState
  ])

  const open = useCallback(() => {
    const state = editorStateRef.current
    const snapshot = sourceRepositoryRef.current().getSnapshot()
    const paneState = createSourcePaneState(state)
    const sourceSelectionState = sourceSelectionRef.current
    const transientContext = transientSourceLanguageContextRef.current
    if (
      (hasActiveSourceLens || state.activeEditingSurface === 'preamble') &&
      !transientContext
    ) {
      return
    }
    const canonicalSurface =
      state.activeEditingSurface === 'source' ? 'source' : 'document'
    const insertionSession: SymbolInsertionSession =
      hasActiveSourceLens &&
      transientContext
        ? {
            activeSurface: 'lens',
            rootPath: snapshot.rootPath,
            sourceRevision: snapshot.sourceRevision,
            transientSessionId: transientContext.sessionId
          }
        : state.activeEditingSurface === 'preamble' && transientContext
          ? {
              activeSurface: 'preamble',
              rootPath: snapshot.rootPath,
              sourceRevision: snapshot.sourceRevision,
              transientSessionId: transientContext.sessionId
            }
        : {
            activeSurface: canonicalSurface,
            rootPath: snapshot.rootPath,
            sourceRevision: snapshot.sourceRevision,
            target:
              state.activeEditingSurface === 'document' &&
              state.workspace.sourceRevision !== snapshot.sourceRevision
                ? null
                : createSymbolInsertionTarget({
                    activeSurface: canonicalSurface,
                    hasActiveSourceLens,
                    sourceFilePath: paneState.filePath,
                    sourceSelection:
                      sourceSelectionState?.filePath === paneState.filePath
                        ? sourceSelectionState.selection
                        : paneState.sourceSelection,
                    documentRange: state.selectedSourceRange
                  })
          }
    insertionSessionRef.current = insertionSession
    prefetchedSyntaxModeRef.current = null
    if (
      (insertionSession.activeSurface === 'lens' ||
        insertionSession.activeSurface === 'preamble') &&
      transientContext
    ) {
      const activeTransientEditor = readActiveMonacoCommandSelection()
      if (
        activeTransientEditor?.surface === insertionSession.activeSurface &&
        activeTransientEditor.value === transientContext.localText
      ) {
        const sourceSelection = transientContext.toSourceSelection({
          start: activeTransientEditor.start,
          end: activeTransientEditor.end
        })
        prefetchSyntaxMode({
          session: insertionSession,
          workspace: createWorkspaceProviderInput(state.workspace),
          document: transientContext.document,
          offset: sourceSelection.start
        })
      }
    } else if (
      !isTransientSymbolInsertionSession(insertionSession) &&
      insertionSession.target
    ) {
      const insertionState =
        state.workspace.rootPath === snapshot.rootPath &&
        state.workspace.sourceRevision === snapshot.sourceRevision
          ? state
          : projectWorkspaceSourceSnapshot(state, snapshot)
      prefetchSyntaxMode({
        session: insertionSession,
        workspace: createWorkspaceProviderInput(insertionState.workspace),
        document: createSourceEditorDocument({
          workspace: insertionState.workspace,
          filePath: insertionSession.target.filePath
        }),
        offset: insertionSession.target.startOffset
      })
    }
    setAnchorRect(
      state.activeEditingSurface === 'source' ||
      state.activeEditingSurface === 'preamble'
        ? readActiveMonacoCaretViewportRect() ?? sourceCaretViewportRectRef.current
        : createSymbolPaletteAnchorRect(
            queryDocumentScrollTargetRects(
              document.querySelector<HTMLElement>('.documentSurface') ?? document.body
            )
          )
    )
    setIsOpen(true)
  }, [
    editorStateRef,
    hasActiveSourceLens,
    prefetchSyntaxMode
  ])

  useEffect(() => {
    if (!api) return
    return api.onShow(open)
  }, [api, open])

  const close = useCallback(() => {
    const session = insertionSessionRef.current
    setIsOpen(false)
    insertionSessionRef.current = null
    prefetchedSyntaxModeRef.current = null
    if (session?.activeSurface === 'lens' || session?.activeSurface === 'preamble') {
      window.setTimeout(() => focusActiveMonacoEditor(), 0)
    } else if (editorStateRef.current.activeEditingSurface === 'document') {
      setDocumentFocusRequest((request) => request + 1)
    }
  }, [editorStateRef])
  const recordSourceSelection = useCallback(
    (filePath: string, selection: SourceSelection): void => {
      sourceSelectionRef.current = { filePath, selection }
    },
    []
  )
  const recordSourceCaretViewportRect = useCallback(
    (rect: SourceEditorCaretViewportRect | null): void => {
      sourceCaretViewportRectRef.current = rect
    },
    []
  )
  const acknowledgeSourceInsertion = useCallback((requestId: number): void => {
    const pending = pendingSourceInsertionRef.current
    if (pending?.id === requestId) {
      pendingSourceInsertionRef.current = null
      const snapshot = sourceRepositoryRef.current().getSnapshot()
      const fileSource = pending.session.target
        ? snapshot.files.get(pending.session.target.filePath)?.text.getText()
        : undefined
      const wasApplied =
        snapshot.rootPath === pending.session.rootPath &&
        snapshot.sourceRevision === pending.session.sourceRevision + 1 &&
        fileSource === pending.expectedSource
      if (wasApplied && insertionSessionRef.current === pending.session) {
        const nextInsertionSession = advanceSymbolInsertionSession({
          session: pending.session,
          sourceRevision: snapshot.sourceRevision,
          insertionText: pending.insertionText
        })
        insertionSessionRef.current = nextInsertionSession
        prefetchCanonicalSyntaxMode({
          session: nextInsertionSession,
          state: editorStateRef.current,
          snapshot
        })
      } else if (!wasApplied && insertionSessionRef.current === pending.session) {
        insertionSessionRef.current = null
      }
      if (wasApplied) {
        pending.resolve()
      } else {
        pending.reject(new Error('The source editor did not apply the symbol insertion'))
      }
    }
    setSourceInsertionRequest((request) => request?.id === requestId ? null : request)
  }, [editorStateRef, prefetchCanonicalSyntaxMode])

  return {
    isOpen,
    sourceLensOwned: isOpen && insertionSessionRef.current?.activeSurface === 'lens',
    anchorRect,
    documentFocusRequest,
    sourceInsertionRequest,
    loadSymbols,
    insertSymbol,
    open,
    close,
    recordSourceSelection,
    recordSourceCaretViewportRect,
    acknowledgeSourceInsertion
  }
}

function readPrefetchedSyntaxMode({
  prefetched,
  session,
  offset
}: {
  prefetched: PrefetchedSymbolSyntaxMode | null
  session: SymbolInsertionSession
  offset: number
}): Promise<TypstSyntaxMode | null> | undefined {
  return prefetched?.session === session && prefetched.offset === offset
    ? prefetched.request
    : undefined
}

function createSymbolInsertionWorkspace({
  state,
  snapshot,
  filePath
}: {
  state: EditorState
  snapshot: WorkspaceSourceSnapshot
  filePath: string
}): EditorState['workspace'] | null {
  const source = snapshot.files.get(filePath)?.text.getText()
  if (source === undefined || snapshot.mainFilePath === null) return null
  if (
    state.workspace.rootPath === snapshot.rootPath &&
    state.workspace.mainFilePath === snapshot.mainFilePath &&
    state.workspace.sourceRevision === snapshot.sourceRevision &&
    state.workspace.files[filePath]?.contents === source
  ) {
    return createWorkspaceProviderInput(state.workspace)
  }
  const providerWorkspace = createWorkspaceProviderInput(state.workspace)
  return {
    ...providerWorkspace,
    rootPath: snapshot.rootPath,
    mainFilePath: snapshot.mainFilePath,
    files: {
      ...providerWorkspace.files,
      [filePath]: { path: filePath, contents: source }
    },
    sourceRevision: snapshot.sourceRevision
  }
}
