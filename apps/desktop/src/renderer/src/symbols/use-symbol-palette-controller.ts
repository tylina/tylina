import { useCallback, useEffect, useRef, useState } from 'react'
import type { Dispatch, RefObject, SetStateAction } from 'react'

import {
  createSourcePaneState,
  type EditorState,
  type SourceSelection
} from '../editor/state'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import { projectWorkspaceSourceSnapshot } from '../editor/source-repository/editor-state-projection'
import { createCollapsedSourceRange } from '../editor/source-text'
import { queryDocumentScrollTargetRects } from '../document/scroll'
import type { SourceEditorLanguageServiceSession } from '../source-editor/language-service/session'
import type {
  SourceEditorCaretViewportRect,
  SourceEditorInsertionRequest
} from '../source-editor/model'
import {
  createSymbolInsertionTarget,
  type SymbolInsertionTarget
} from './insertion-target'
import {
  loadTinymistSymbols,
  resolveTinymistSymbolInsertion
} from './language-service'
import type { TypstSymbol } from './model'
import {
  createSymbolPaletteAnchorRect,
  type SymbolPaletteAnchorRect
} from './placement'

interface SymbolPaletteShowApi {
  onShow(handler: () => void): () => void
}

interface SymbolPaletteInsertionSession {
  activeSurface: 'document' | 'source'
  rootPath: string
  sourceRevision: number
  target: SymbolInsertionTarget | null
}

export function useSymbolPaletteController({
  api,
  hasActiveSourceLens,
  languageServiceSession,
  editorStateRef,
  setEditorState,
  sourceRepository
}: {
  api: SymbolPaletteShowApi | undefined
  hasActiveSourceLens: boolean
  languageServiceSession: SourceEditorLanguageServiceSession | null
  editorStateRef: RefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  sourceRepository: () => MonacoWorkspaceSourceRepository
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
  const insertionSessionRef = useRef<SymbolPaletteInsertionSession | null>(null)

  const loadSymbols = useCallback(() => {
    if (!languageServiceSession) {
      return Promise.reject(new Error('Tinymist is not ready'))
    }
    return loadTinymistSymbols({
      session: languageServiceSession,
      workspace: editorStateRef.current.workspace
    })
  }, [editorStateRef, languageServiceSession])

  const insertSymbol = useCallback(async (symbol: TypstSymbol) => {
    const state = editorStateRef.current
    const insertionSession = insertionSessionRef.current
    if (!languageServiceSession) {
      throw new Error('Tinymist is not ready')
    }
    if (
      !insertionSession ||
      insertionSession.rootPath !== state.workspace.rootPath ||
      insertionSession.sourceRevision !== state.workspace.sourceRevision
    ) {
      throw new Error('The document changed after opening the symbol palette')
    }
    const target = insertionSession.target
    if (!target) {
      throw new Error('Choose an editable position before inserting a symbol')
    }
    if (!state.workspace.files[target.filePath]) {
      throw new Error('The selected source file is not editable in this workspace')
    }

    const insertionText = await resolveTinymistSymbolInsertion({
      session: languageServiceSession,
      workspace: state.workspace,
      filePath: target.filePath,
      startOffset: target.startOffset,
      endOffset: target.endOffset,
      symbol
    })
    const currentState = editorStateRef.current
    if (
      currentState.workspace.rootPath !== state.workspace.rootPath ||
      currentState.workspace.sourceRevision !== state.workspace.sourceRevision
    ) {
      throw new Error('The document changed while resolving the symbol insertion')
    }

    if (insertionSession.activeSurface === 'source') {
      sourceInsertionRequestIdRef.current += 1
      setSourceInsertionRequest({
        id: sourceInsertionRequestIdRef.current,
        documentUri: createSourcePaneState(currentState).document.uri,
        text: insertionText,
        selection: { start: target.startOffset, end: target.endOffset }
      })
      return
    }

    if (
      currentState.selectedSourceRange?.filePath !== target.filePath ||
      currentState.selectedSourceRange.start.offset !== target.startOffset ||
      currentState.selectedSourceRange.end.offset !== target.endOffset
    ) {
      throw new Error('The Document insertion target changed while choosing a symbol')
    }
    const repository = sourceRepository()
    const snapshot = repository.getSnapshot()
    const file = snapshot.files.get(target.filePath)
    if (!file || snapshot.revision !== currentState.workspace.sourceRevision) {
      throw new Error('The source is not ready for an atomic symbol edit')
    }
    const result = repository.applyWorkspaceTextEdit({
      workspaceId: snapshot.id,
      workspaceRevision: snapshot.revision,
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
    const nextSource = result.snapshot.files.get(target.filePath)?.text.getText()
    if (nextSource === undefined) {
      throw new Error('The inserted symbol source disappeared')
    }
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
    setDocumentFocusRequest((request) => request + 1)
  }, [editorStateRef, languageServiceSession, setEditorState, sourceRepository])

  useEffect(() => {
    if (!api) {
      return
    }
    return api.onShow(() => {
      const state = editorStateRef.current
      const paneState = createSourcePaneState(state)
      const sourceSelectionState = sourceSelectionRef.current
      insertionSessionRef.current = {
        activeSurface: state.activeEditingSurface,
        rootPath: state.workspace.rootPath,
        sourceRevision: state.workspace.sourceRevision,
        target: createSymbolInsertionTarget({
          activeSurface: state.activeEditingSurface,
          hasActiveSourceLens,
          sourceFilePath: paneState.filePath,
          sourceSelection:
            sourceSelectionState?.filePath === paneState.filePath
              ? sourceSelectionState.selection
              : null,
          documentRange: state.selectedSourceRange
        })
      }
      setAnchorRect(
        state.activeEditingSurface === 'source'
          ? sourceCaretViewportRectRef.current
          : createSymbolPaletteAnchorRect(
              queryDocumentScrollTargetRects(
                document.querySelector<HTMLElement>('.documentSurface') ?? document.body
              )
            )
      )
      setIsOpen(true)
    })
  }, [api, editorStateRef, hasActiveSourceLens])

  const close = useCallback(() => setIsOpen(false), [])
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
    setSourceInsertionRequest((request) => request?.id === requestId ? null : request)
  }, [])

  return {
    isOpen,
    anchorRect,
    documentFocusRequest,
    sourceInsertionRequest,
    loadSymbols,
    insertSymbol,
    close,
    recordSourceSelection,
    recordSourceCaretViewportRect,
    acknowledgeSourceInsertion
  }
}
