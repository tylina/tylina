import { useCallback, useEffect, useRef, useState } from 'react'
import type { Dispatch, RefObject, SetStateAction } from 'react'
import type { WorkspaceState } from '@tylina/document-intelligence'

import type { RenderedSvgPage, TylinaApi } from '@tylina/editor-host/document-intelligence'
import type { EditorToolsApi } from '@tylina/editor-host/editor-tools'
import {
  createSourcePaneState,
  createWorkspaceProviderInput,
  type EditorState,
  type SourceSelection
} from '../editor/state'
import { createSourceInsertionTarget } from '../editor/source-insertion-target'
import { createCollapsedSourceRange } from '../editor/source-text'
import { projectWorkspaceSourceSnapshot } from '../editor/source-repository/editor-state-projection'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import type { WorkspaceSourceSnapshot } from '../editor/source-repository/types'
import {
  createSourceEditorDocument,
  type SourceEditorInsertionRequest
} from '../source-editor/model'
import {
  applyTextEditToActiveMonacoEditor,
  focusActiveMonacoEditor
} from '../source-editor/monaco/active-editor-command'
import {
  applyPreambleSourceToWorkspace,
  captureActivePreambleEditSession,
  isCurrentActivePreambleEditSession
} from '../editor-tools/preamble-edit-session'
import {
  createQuiverInsertionSource,
  createQuiverPlannedEdit,
  createQuiverPreviewWorkspace,
  isCurrentQuiverInsertionSession,
  type QuiverExportResult,
  type QuiverInsertionSession,
  type QuiverPlannedEdit
} from './model'

export type QuiverToolIssue =
  | { code: 'no-target' | 'finish-lens' | 'stale' }
  | { code: 'compile' | 'bridge'; detail: string }

export interface QuiverPreviewDraft {
  edit: QuiverPlannedEdit
  incompatibilities: string[]
}

export interface QuiverToolState {
  stage: 'idle' | 'planning' | 'compiling' | 'ready' | 'inserting' | 'error'
  issue: QuiverToolIssue | null
  draft: QuiverPreviewDraft | null
  pages: RenderedSvgPage[]
}

interface PendingQuiverSourceInsertion {
  id: number
  session: QuiverInsertionSession
  expectedSource: string
}

export function useQuiverController({
  showApi,
  documentIntelligence,
  hasActiveSourceLens,
  editorStateRef,
  setEditorState,
  sourceRepository,
  restorePreambleFocus
}: {
  showApi: Pick<EditorToolsApi, 'onShowQuiver'> | undefined
  documentIntelligence: Pick<
    TylinaApi['documentIntelligence'],
    'prepareSourceEdit' | 'compileToSvgPages' | 'renderedSelectionBoxesForSourceRange'
  > | undefined
  hasActiveSourceLens: boolean
  editorStateRef: RefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  sourceRepository(): MonacoWorkspaceSourceRepository
  restorePreambleFocus(): void
}) {
  const [isOpen, setIsOpen] = useState(false)
  const [documentFocusRequest, setDocumentFocusRequest] = useState(0)
  const [sourceInsertionRequest, setSourceInsertionRequest] =
    useState<SourceEditorInsertionRequest | null>(null)
  const [previewOnBlankDocument, setPreviewOnBlankDocument] = useState(false)
  const [toolState, setToolState] = useState<QuiverToolState>({
    stage: 'idle', issue: null, draft: null, pages: []
  })
  const sourceSelectionRef = useRef<{
    filePath: string
    selection: SourceSelection
  } | null>(null)
  const sessionRef = useRef<QuiverInsertionSession | null>(null)
  const pendingSourceInsertionRef = useRef<PendingQuiverSourceInsertion | null>(null)
  const sourceInsertionRequestIdRef = useRef(0)
  const previewRequestRef = useRef(0)
  const insertRequestedRef = useRef(false)
  const lastExportResultRef = useRef<QuiverExportResult | null>(null)
  const sourceRepositoryRef = useRef(sourceRepository)
  const restorePreambleFocusRef = useRef(restorePreambleFocus)
  sourceRepositoryRef.current = sourceRepository
  restorePreambleFocusRef.current = restorePreambleFocus

  const restoreFocus = useCallback((surface: QuiverInsertionSession['activeSurface']): void => {
    if (surface === 'document') {
      setDocumentFocusRequest((request) => request + 1)
    } else if (surface === 'preamble') {
      restorePreambleFocusRef.current()
    } else {
      window.setTimeout(focusActiveMonacoEditor, 0)
    }
  }, [])

  const open = useCallback((): void => {
    const state = editorStateRef.current
    const snapshot = sourceRepositoryRef.current().getSnapshot()
    const projectedState =
      state.workspace.rootPath === snapshot.rootPath &&
      state.workspace.sourceRevision === snapshot.sourceRevision
        ? state
        : projectWorkspaceSourceSnapshot(state, snapshot)
    const pane = createSourcePaneState(projectedState)
    const recordedSelection = sourceSelectionRef.current
    const activePreamble = captureActivePreambleEditSession({
      state: projectedState,
      snapshot
    })
    const target = createSourceInsertionTarget({
      activeSurface: state.activeEditingSurface,
      hasActiveSourceLens,
      sourceFilePath: activePreamble?.filePath ?? pane.filePath,
      sourceSelection:
        activePreamble?.selection ?? (
          recordedSelection?.filePath === pane.filePath
            ? recordedSelection.selection
            : pane.sourceSelection
        ),
      documentRange: state.selectedSourceRange
    })
    const file = target ? snapshot.files.get(target.filePath) : null
    const expectedSource = target
      ? state.activeEditingSurface === 'preamble'
        ? activePreamble?.source
        : file?.text.getText()
      : undefined
    const hasTarget = Boolean(
      target && file && expectedSource !== undefined && target.filePath.endsWith('.typ')
    )
    sessionRef.current = target && file && expectedSource !== undefined &&
      target.filePath.endsWith('.typ')
      ? {
          activeSurface: state.activeEditingSurface,
          rootPath: snapshot.rootPath,
          sourceRevision: snapshot.sourceRevision,
          fileVersion: file.version,
          expectedSource,
          target
        }
      : null
    previewRequestRef.current += 1
    insertRequestedRef.current = false
    lastExportResultRef.current = null
    setPreviewOnBlankDocument(false)
    setToolState({
      stage: hasTarget ? 'idle' : 'error',
      issue: hasActiveSourceLens
        ? { code: 'finish-lens' }
        : hasTarget ? null : { code: 'no-target' },
      draft: null,
      pages: []
    })
    setIsOpen(true)
  }, [editorStateRef, hasActiveSourceLens])

  useEffect(() => showApi?.onShowQuiver(open), [open, showApi])

  const close = useCallback((): void => {
    if (toolState.stage === 'inserting') return
    previewRequestRef.current += 1
    insertRequestedRef.current = false
    const surface = sessionRef.current?.activeSurface
    sessionRef.current = null
    setIsOpen(false)
    setToolState({ stage: 'idle', issue: null, draft: null, pages: [] })
    if (surface) restoreFocus(surface)
  }, [restoreFocus, toolState.stage])

  const preview = useCallback(async (result: QuiverExportResult): Promise<void> => {
    insertRequestedRef.current = false
    lastExportResultRef.current = result
    const requestId = ++previewRequestRef.current
    const session = sessionRef.current
    if (!session) {
      setToolState({
        stage: 'error', issue: { code: 'no-target' }, draft: null, pages: []
      })
      return
    }
    if (!documentIntelligence) {
      setToolState({
        stage: 'error',
        issue: { code: 'compile', detail: 'Tinymist is not ready' },
        draft: null,
        pages: []
      })
      return
    }
    setToolState((current) => ({ ...current, stage: 'planning', issue: null }))

    try {
      const repository = sourceRepositoryRef.current()
      const initialSnapshot = repository.getSnapshot()
      assertCurrentSession(repository, session)
      const workspace = createWorkspaceProviderInput(createQuiverSessionWorkspace({
        state: editorStateRef.current,
        snapshot: initialSnapshot,
        session
      }))
      const insertionSource = createQuiverInsertionSource(result.source)
      const plan = await documentIntelligence.prepareSourceEdit({
        workspace,
        filePath: session.target.filePath,
        startOffset: session.target.startOffset,
        endOffset: session.target.endOffset,
        replacement: insertionSource
      })
      assertCurrentSession(repository, session)
      const edit = createQuiverPlannedEdit({ workspace, session, plan })
      const draft = { edit, incompatibilities: result.incompatibilities }
      const previewWorkspace = createQuiverPreviewWorkspace(
        workspace,
        edit,
        previewOnBlankDocument
      )
      if (previewRequestRef.current !== requestId) return
      setToolState((current) => ({
        ...current,
        stage: 'compiling',
        issue: null,
        draft
      }))
      const pages = await documentIntelligence.compileToSvgPages({ workspace: previewWorkspace })
      const previewFileSource = previewWorkspace.files[edit.filePath]?.contents
      const boxes = await documentIntelligence.renderedSelectionBoxesForSourceRange({
        workspace: previewWorkspace,
        filePath: edit.filePath,
        startOffset: previewOnBlankDocument ? 0 : edit.startOffset,
        endOffset: previewOnBlankDocument
          ? previewFileSource?.length ?? 0
          : edit.startOffset + edit.replacement.length
      }).catch(() => [])
      assertCurrentSession(repository, session)
      if (previewRequestRef.current !== requestId) return
      const affectedPages = new Set(boxes.map((box) => box.pageIndex))
      setToolState({
        stage: 'ready',
        issue: null,
        draft,
        pages: affectedPages.size > 0
          ? pages.filter((page) => affectedPages.has(page.pageIndex))
          : pages
      })
    } catch (error) {
      if (previewRequestRef.current !== requestId) return
      insertRequestedRef.current = false
      const detail = error instanceof Error ? error.message : String(error)
      setToolState((current) => ({
        stage: 'error',
        issue: detail === 'stale'
          ? { code: 'stale' }
          : { code: 'compile', detail },
        draft: current.draft,
        pages: current.pages
      }))
    }
  }, [documentIntelligence, editorStateRef, previewOnBlankDocument])

  useEffect(() => {
    if (!isOpen || !lastExportResultRef.current) return
    void preview(lastExportResultRef.current)
  }, [isOpen, preview])

  const reportBridgeError = useCallback((detail: string): void => {
    insertRequestedRef.current = false
    setToolState((current) => ({
      ...current, stage: 'error', issue: { code: 'bridge', detail }
    }))
  }, [])

  const insert = useCallback((): void => {
    const session = sessionRef.current
    const draft = toolState.draft
    if (!session) return
    if (!draft || toolState.stage !== 'ready') {
      if (toolState.stage === 'planning' || toolState.stage === 'compiling') {
        insertRequestedRef.current = true
      }
      return
    }
    insertRequestedRef.current = false
    const repository = sourceRepositoryRef.current()
    const snapshot = repository.getSnapshot()
    const file = snapshot.files.get(session.target.filePath)
    try {
      assertCurrentSession(repository, session)
    } catch {
      setToolState((current) => ({
        ...current, stage: 'error', issue: { code: 'stale' }
      }))
      return
    }
    if (!file) return

    setToolState((current) => ({ ...current, stage: 'inserting', issue: null }))
    if (session.activeSurface === 'preamble') {
      const caretOffset = draft.edit.startOffset + draft.edit.replacement.length
      const applied = applyTextEditToActiveMonacoEditor({
        surface: 'preamble',
        expectedValue: session.expectedSource,
        selection: {
          start: session.target.startOffset,
          end: session.target.endOffset
        },
        editRange: {
          start: draft.edit.startOffset,
          end: draft.edit.endOffset
        },
        text: draft.edit.replacement,
        source: 'quiver',
        afterSelection: { start: caretOffset, end: caretOffset }
      })
      if (!applied) {
        setToolState((current) => ({
          ...current, stage: 'error', issue: { code: 'stale' }
        }))
        return
      }
      sessionRef.current = null
      setIsOpen(false)
      setToolState({ stage: 'idle', issue: null, draft: null, pages: [] })
      restoreFocus('preamble')
      return
    }
    if (session.activeSurface === 'source') {
      sourceInsertionRequestIdRef.current += 1
      const id = sourceInsertionRequestIdRef.current
      pendingSourceInsertionRef.current = {
        id,
        session,
        expectedSource:
          file.text.getText().slice(0, draft.edit.startOffset) +
          draft.edit.replacement +
          file.text.getText().slice(draft.edit.endOffset)
      }
      const workspace = projectWorkspaceSourceSnapshot(
        editorStateRef.current,
        snapshot
      ).workspace
      setSourceInsertionRequest({
        owner: 'quiver',
        id,
        documentUri: createSourceEditorDocument({
          workspace,
          filePath: draft.edit.filePath
        }).uri,
        text: draft.edit.replacement,
        selection: { start: draft.edit.startOffset, end: draft.edit.endOffset }
      })
      return
    }

    const result = repository.applyWorkspaceTextEdit({
      workspaceId: snapshot.id,
      workspaceRevision: snapshot.revision,
      label: 'Insert commutative diagram',
      code: 'tylina.quiver.insert',
      files: [{
        filePath: draft.edit.filePath,
        fileVersion: file.version,
        edits: [{
          start: draft.edit.startOffset,
          end: draft.edit.endOffset,
          insert: draft.edit.replacement
        }]
      }]
    })
    if (result.status !== 'applied') {
      setToolState((current) => ({
        ...current, stage: 'error', issue: { code: 'stale' }
      }))
      return
    }
    const nextSource = result.snapshot.files.get(draft.edit.filePath)?.text.getText()
    if (nextSource === undefined) {
      setToolState((current) => ({
        ...current, stage: 'error', issue: { code: 'stale' }
      }))
      return
    }
    const selectedSourceRange = createCollapsedSourceRange({
      source: nextSource,
      mainFilePath: draft.edit.filePath,
      offset: draft.edit.startOffset + draft.edit.replacement.length
    })
    setEditorState((current) => ({
      ...projectWorkspaceSourceSnapshot(current, result.snapshot),
      sourceLensPreview: null,
      documentComposition: null,
      documentAnchor: null,
      compileError: null,
      selectedSourceRange,
      selectionLadderStack: [],
      selectedRenderedPositions: [],
      selectedRenderedSelectionBoxes: []
    }))
    sessionRef.current = null
    setIsOpen(false)
    setToolState({ stage: 'idle', issue: null, draft: null, pages: [] })
    restoreFocus(session.activeSurface)
  }, [editorStateRef, restoreFocus, setEditorState, toolState])

  useEffect(() => {
    if (!insertRequestedRef.current || toolState.stage !== 'ready') return
    insert()
  }, [insert, toolState.stage])

  const acknowledgeSourceInsertion = useCallback((requestId: number): void => {
    const pending = pendingSourceInsertionRef.current
    if (!pending || pending.id !== requestId) return
    pendingSourceInsertionRef.current = null
    setSourceInsertionRequest((request) => request?.id === requestId ? null : request)
    const snapshot = sourceRepositoryRef.current().getSnapshot()
    const actual = snapshot.files.get(pending.session.target.filePath)?.text.getText()
    if (
      snapshot.rootPath !== pending.session.rootPath ||
      snapshot.sourceRevision !== pending.session.sourceRevision + 1 ||
      actual !== pending.expectedSource
    ) {
      setToolState((current) => ({
        ...current, stage: 'error', issue: { code: 'stale' }
      }))
      return
    }
    sessionRef.current = null
    setIsOpen(false)
    setToolState({ stage: 'idle', issue: null, draft: null, pages: [] })
  }, [])

  const recordSourceSelection = useCallback((filePath: string, selection: SourceSelection) => {
    sourceSelectionRef.current = { filePath, selection }
  }, [])

  return {
    isOpen,
    previewOnBlankDocument,
    documentFocusRequest,
    sourceInsertionRequest,
    toolState,
    open,
    close,
    preview,
    setPreviewOnBlankDocument,
    insert,
    reportBridgeError,
    recordSourceSelection,
    acknowledgeSourceInsertion
  }
}

function assertCurrentSession(
  repository: MonacoWorkspaceSourceRepository,
  session: QuiverInsertionSession
): void {
  const snapshot = repository.getSnapshot()
  const file = snapshot.files.get(session.target.filePath)
  if (!isCurrentQuiverInsertionSession({
    session,
    rootPath: snapshot.rootPath,
    sourceRevision: snapshot.sourceRevision,
    fileVersion: file?.version ?? null
  })) {
    throw new Error('stale')
  }
  if (session.activeSurface !== 'preamble') return
  if (!isCurrentActivePreambleEditSession({
    filePath: session.target.filePath,
    source: session.expectedSource,
    selection: {
      start: session.target.startOffset,
      end: session.target.endOffset
    }
  })) {
    throw new Error('stale')
  }
}

function createQuiverSessionWorkspace({
  state,
  snapshot,
  session
}: {
  state: EditorState
  snapshot: WorkspaceSourceSnapshot
  session: QuiverInsertionSession
}): WorkspaceState {
  const workspace = projectWorkspaceSourceSnapshot(state, snapshot).workspace
  if (session.activeSurface !== 'preamble') return workspace
  return applyPreambleSourceToWorkspace({
    workspace,
    filePath: session.target.filePath,
    source: session.expectedSource
  })
}
