import { useCallback, useEffect, useRef, useState } from 'react'
import type { Dispatch, RefObject, SetStateAction } from 'react'
import type { SourceEditPlan, SourceRange, WorkspaceState } from '@tylina/document-intelligence'

import type { RenderedSvgPage, TylinaApi } from '@tylina/editor-host/document-intelligence'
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
  focusActiveMonacoEditor,
  readActiveMonacoCommandSelection
} from '../source-editor/monaco/active-editor-command'
import {
  applyPreambleSourceToWorkspace,
  captureActivePreambleEditSession,
  isCurrentActivePreambleEditSession
} from './preamble-edit-session'
import {
  createSourceToolPlannedEdit,
  createSourceToolPreviewWorkspace,
  isCurrentSourceToolInsertionSession,
  type SourceToolInsertionSession,
  type SourceToolPlannedEdit
} from './source-tool-transaction'

export type SourceToolIssue =
  | { code: 'no-target' | 'finish-lens' | 'stale' }
  | { code: 'compile'; detail: string }

export interface SourceToolState {
  stage: 'idle' | 'planning' | 'compiling' | 'ready' | 'inserting' | 'error'
  issue: SourceToolIssue | null
  draft: SourceToolPlannedEdit | null
  pages: RenderedSvgPage[]
}

interface PendingSourceInsertion {
  id: number
  session: SourceToolInsertionSession
  expectedSource: string
}

export interface SourceToolPlanContext {
  workspace: WorkspaceState
  session: SourceToolInsertionSession
}

export function useSourceToolTransaction({
  owner,
  commandCode,
  historyLabel,
  targetMode = 'selection',
  documentIntelligence,
  hasActiveSourceLens,
  editorStateRef,
  setEditorState,
  sourceRepository,
  restorePreambleFocus,
  onInserted
}: {
  owner: SourceEditorInsertionRequest['owner']
  commandCode: string
  historyLabel: string
  targetMode?: 'selection' | 'file'
  documentIntelligence: Pick<
    TylinaApi['documentIntelligence'],
    'compileToSvgPages' | 'renderedSelectionBoxesForSourceRange'
  > | undefined
  hasActiveSourceLens: boolean
  editorStateRef: RefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  sourceRepository(): MonacoWorkspaceSourceRepository
  restorePreambleFocus(): void
  onInserted?(): void
}) {
  const [isOpen, setIsOpen] = useState(false)
  const [documentFocusRequest, setDocumentFocusRequest] = useState(0)
  const [sourceInsertionRequest, setSourceInsertionRequest] =
    useState<SourceEditorInsertionRequest | null>(null)
  const [previewOnBlankDocument, setPreviewOnBlankDocument] = useState(false)
  const [toolState, setToolState] = useState<SourceToolState>({
    stage: 'idle', issue: null, draft: null, pages: []
  })
  const sourceSelectionRef = useRef<{
    filePath: string
    selection: SourceSelection
  } | null>(null)
  const sessionRef = useRef<SourceToolInsertionSession | null>(null)
  const pendingSourceInsertionRef = useRef<PendingSourceInsertion | null>(null)
  const sourceInsertionRequestIdRef = useRef(0)
  const previewRequestRef = useRef(0)
  const insertRequestedRef = useRef(false)
  const sourceRepositoryRef = useRef(sourceRepository)
  const restorePreambleFocusRef = useRef(restorePreambleFocus)
  const onInsertedRef = useRef(onInserted)
  sourceRepositoryRef.current = sourceRepository
  restorePreambleFocusRef.current = restorePreambleFocus
  onInsertedRef.current = onInserted

  const restoreFocus = useCallback((surface: SourceToolInsertionSession['activeSurface']): void => {
    if (surface === 'document') {
      setDocumentFocusRequest((request) => request + 1)
    } else if (surface === 'preamble') {
      restorePreambleFocusRef.current()
    } else {
      window.setTimeout(focusActiveMonacoEditor, 0)
    }
  }, [])

  const open = useCallback((options?: { documentRange?: SourceRange }): boolean => {
    const state = editorStateRef.current
    const snapshot = sourceRepositoryRef.current().getSnapshot()
    const projectedState =
      state.workspace.rootPath === snapshot.rootPath &&
      state.workspace.sourceRevision === snapshot.sourceRevision
        ? state
        : projectWorkspaceSourceSnapshot(state, snapshot)
    const pane = createSourcePaneState(projectedState)
    const recordedSelection = sourceSelectionRef.current
    const activeMonacoSelection = readActiveMonacoCommandSelection()
    const activeSourceSelection =
      state.activeEditingSurface === 'source' &&
      activeMonacoSelection?.surface === 'source' &&
      Boolean(activeMonacoSelection.filePath) &&
      activeMonacoSelection.value ===
        snapshot.files.get(activeMonacoSelection.filePath ?? '')?.text.getText()
        ? {
            filePath: activeMonacoSelection.filePath!,
            value: activeMonacoSelection.value,
            start: activeMonacoSelection.start,
            end: activeMonacoSelection.end
          }
        : null
    const activePreambleSelection = captureActivePreambleEditSession({
      state: projectedState,
      snapshot
    })
    const activeSurfaceSelection = activeSourceSelection ?? (
      activePreambleSelection
        ? {
            filePath: activePreambleSelection.filePath,
            value: activePreambleSelection.source,
            ...activePreambleSelection.selection
          }
        : null
    )
    const sourceFilePath = activeSurfaceSelection?.filePath ?? pane.filePath
    const selectionTarget = createSourceInsertionTarget({
      activeSurface: state.activeEditingSurface,
      hasActiveSourceLens,
      sourceFilePath,
      sourceSelection:
        activeSurfaceSelection
          ? { start: activeSurfaceSelection.start, end: activeSurfaceSelection.end }
          : state.activeEditingSurface === 'preamble'
            ? null
            : recordedSelection?.filePath === pane.filePath
              ? recordedSelection.selection
              : pane.sourceSelection,
      documentRange: options?.documentRange ?? state.selectedSourceRange
    })
    const target = selectionTarget ?? (
      targetMode === 'file' && !hasActiveSourceLens &&
        (state.activeEditingSurface !== 'preamble' || activeSurfaceSelection)
        ? {
            filePath: sourceFilePath,
            startOffset: activeSurfaceSelection?.start ?? pane.sourceSelection?.start ?? 0,
            endOffset: activeSurfaceSelection?.end ?? pane.sourceSelection?.end ?? 0
          }
        : null
    )
    const file = target ? snapshot.files.get(target.filePath) : null
    const expectedSource = target
      ? state.activeEditingSurface === 'preamble'
        ? activeSurfaceSelection?.value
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
    return hasTarget
  }, [editorStateRef, hasActiveSourceLens, targetMode])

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

  const clearPreview = useCallback((): void => {
    previewRequestRef.current += 1
    insertRequestedRef.current = false
    if (!sessionRef.current) return
    setToolState((current) => ({
      ...current,
      stage: 'idle',
      issue: null
    }))
  }, [])

  const inspect = useCallback(async <T,>(
    query: (context: SourceToolPlanContext) => Promise<T>
  ): Promise<T> => {
    const session = sessionRef.current
    if (!session) throw new Error('no-target')
    const repository = sourceRepositoryRef.current()
    const snapshot = repository.getSnapshot()
    assertCurrentSession(repository, session)
    const workspace = createSourceToolSessionWorkspace({
      state: editorStateRef.current,
      snapshot,
      session
    })
    const result = await query({ workspace, session })
    assertCurrentSession(repository, session)
    return result
  }, [editorStateRef])

  const preview = useCallback(async (
    prepare: (context: SourceToolPlanContext) => Promise<SourceEditPlan>
  ): Promise<void> => {
    const requestId = ++previewRequestRef.current
    const session = sessionRef.current
    if (!session) {
      insertRequestedRef.current = false
      setToolState({
        stage: 'error', issue: { code: 'no-target' }, draft: null, pages: []
      })
      return
    }
    if (!documentIntelligence) {
      insertRequestedRef.current = false
      setToolState({
        stage: 'error',
        issue: { code: 'compile', detail: 'Tinymist is not ready' },
        draft: null,
        pages: []
      })
      return
    }
    setToolState((current) => ({
      ...current,
      stage: 'planning',
      issue: null
    }))

    try {
      const repository = sourceRepositoryRef.current()
      const initialSnapshot = repository.getSnapshot()
      assertCurrentSession(repository, session)
      const workspace = createWorkspaceProviderInput(createSourceToolSessionWorkspace({
        state: editorStateRef.current,
        snapshot: initialSnapshot,
        session
      }))
      const plan = await prepare({ workspace, session })
      assertCurrentSession(repository, session)
      const edit = createSourceToolPlannedEdit({ workspace, session, plan })
      const previewWorkspace = createSourceToolPreviewWorkspace(
        workspace,
        edit,
        previewOnBlankDocument
      )
      if (previewRequestRef.current !== requestId) return
      setToolState((current) => ({
        ...current,
        stage: 'compiling',
        issue: null,
        draft: edit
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
        draft: edit,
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

  const commitPreparedEdit = useCallback((
    session: SourceToolInsertionSession,
    edit: SourceToolPlannedEdit
  ): void => {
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
      const afterOffset = edit.startOffset + edit.selectionOffset
      const applied = applyTextEditToActiveMonacoEditor({
        surface: 'preamble',
        expectedValue: session.expectedSource,
        selection: {
          start: session.target.startOffset,
          end: session.target.endOffset
        },
        editRange: { start: edit.startOffset, end: edit.endOffset },
        text: edit.replacement,
        source: owner,
        afterSelection: { start: afterOffset, end: afterOffset }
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
      onInsertedRef.current?.()
      restoreFocus('preamble')
      return
    }
    if (session.activeSurface === 'source') {
      const id = ++sourceInsertionRequestIdRef.current
      pendingSourceInsertionRef.current = {
        id,
        session,
        expectedSource:
          file.text.getText().slice(0, edit.startOffset) +
          edit.replacement +
          file.text.getText().slice(edit.endOffset)
      }
      const workspace = projectWorkspaceSourceSnapshot(
        editorStateRef.current,
        snapshot
      ).workspace
      setSourceInsertionRequest({
        owner,
        id,
        documentUri: createSourceEditorDocument({ workspace, filePath: edit.filePath }).uri,
        text: edit.replacement,
        selectionOffset: edit.selectionOffset,
        selection: { start: edit.startOffset, end: edit.endOffset }
      })
      return
    }

    const result = repository.applyWorkspaceTextEdit({
      workspaceId: snapshot.id,
      workspaceRevision: snapshot.revision,
      label: historyLabel,
      code: commandCode,
      files: [{
        filePath: edit.filePath,
        fileVersion: file.version,
        beforeSelections: [{
          anchor: edit.startOffset,
          head: edit.endOffset
        }],
        afterSelections: [{
          anchor: edit.startOffset + edit.selectionOffset,
          head: edit.startOffset + edit.selectionOffset
        }],
        edits: [{ start: edit.startOffset, end: edit.endOffset, insert: edit.replacement }]
      }]
    })
    if (result.status !== 'applied') {
      setToolState((current) => ({
        ...current, stage: 'error', issue: { code: 'stale' }
      }))
      return
    }
    const nextSource = result.snapshot.files.get(edit.filePath)?.text.getText()
    if (nextSource === undefined) {
      setToolState((current) => ({
        ...current, stage: 'error', issue: { code: 'stale' }
      }))
      return
    }
    const selectedSourceRange = createCollapsedSourceRange({
      source: nextSource,
      mainFilePath: edit.filePath,
      offset: edit.startOffset + edit.selectionOffset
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
    onInsertedRef.current?.()
    restoreFocus(session.activeSurface)
  }, [
    commandCode,
    editorStateRef,
    historyLabel,
    owner,
    restoreFocus,
    setEditorState
  ])

  const prepareAndInsert = useCallback(async (
    prepare: (context: SourceToolPlanContext) => Promise<SourceEditPlan>
  ): Promise<void> => {
    const requestId = ++previewRequestRef.current
    const session = sessionRef.current
    if (!session) return
    insertRequestedRef.current = false
    setToolState({
      stage: 'planning',
      issue: null,
      draft: null,
      pages: []
    })

    try {
      const repository = sourceRepositoryRef.current()
      const snapshot = repository.getSnapshot()
      assertCurrentSession(repository, session)
      const workspace = createWorkspaceProviderInput(createSourceToolSessionWorkspace({
        state: editorStateRef.current,
        snapshot,
        session
      }))
      const plan = await prepare({ workspace, session })
      assertCurrentSession(repository, session)
      if (previewRequestRef.current !== requestId) return
      const edit = createSourceToolPlannedEdit({ workspace, session, plan })
      commitPreparedEdit(session, edit)
    } catch (error) {
      if (previewRequestRef.current !== requestId) return
      const detail = error instanceof Error ? error.message : String(error)
      setToolState({
        stage: 'error',
        issue: detail === 'stale'
          ? { code: 'stale' }
          : { code: 'compile', detail },
        draft: null,
        pages: []
      })
    }
  }, [commitPreparedEdit, editorStateRef])

  const insert = useCallback((): void => {
    const session = sessionRef.current
    const edit = toolState.draft
    if (!session) return
    if (!edit || toolState.stage !== 'ready') {
      if (
        toolState.stage === 'idle' ||
        toolState.stage === 'planning' ||
        toolState.stage === 'compiling'
      ) {
        insertRequestedRef.current = true
      }
      return
    }
    insertRequestedRef.current = false
    commitPreparedEdit(session, edit)
  }, [commitPreparedEdit, toolState])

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
    onInsertedRef.current?.()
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
    clearPreview,
    setPreviewOnBlankDocument,
    inspect,
    preview,
    prepareAndInsert,
    insert,
    recordSourceSelection,
    acknowledgeSourceInsertion
  }
}

function assertCurrentSession(
  repository: MonacoWorkspaceSourceRepository,
  session: SourceToolInsertionSession
): void {
  const snapshot = repository.getSnapshot()
  const file = snapshot.files.get(session.target.filePath)
  if (!isCurrentSourceToolInsertionSession({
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

function createSourceToolSessionWorkspace({
  state,
  snapshot,
  session
}: {
  state: EditorState
  snapshot: WorkspaceSourceSnapshot
  session: SourceToolInsertionSession
}): WorkspaceState {
  const workspace = projectWorkspaceSourceSnapshot(state, snapshot).workspace
  if (session.activeSurface !== 'preamble') return workspace
  return applyPreambleSourceToWorkspace({
    workspace,
    filePath: session.target.filePath,
    source: session.expectedSource
  })
}
