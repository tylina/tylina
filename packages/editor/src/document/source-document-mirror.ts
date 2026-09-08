import { startTransition, useCallback, useEffect, useRef, useState } from 'react'
import type { SourceRange } from '@tylina/document-intelligence'
import type { RenderedPosition, RenderedSelectionBox, TylinaApi } from '@tylina/editor-host/document-intelligence'
import { createSourceRangeForSelection, createWorkspaceProviderInput, type EditorState, type SourceSelection } from '../editor/state'
import { prioritizeRenderedPositionsForPoint, prioritizeRenderedSelectionBoxesForPoint,
  type DocumentRenderedPositionPreference } from './use-rendered-source-feedback'

export interface SourceDocumentMirrorRequest {
  workspaceRootPath: string
  filePath: string
  source: string
  range: SourceRange
}

export interface SourceDocumentMirrorFeedback {
  positions: RenderedPosition[]
  selectionBoxes: RenderedSelectionBox[]
}

const EMPTY_SOURCE_DOCUMENT_MIRROR_FEEDBACK: SourceDocumentMirrorFeedback = {
  positions: [],
  selectionBoxes: []
}

type SourceDocumentMirrorProvider = Pick<
  TylinaApi['documentIntelligence'],
  'renderedPositionsForSourceOffset' | 'renderedSelectionBoxesForSourceRange'
>

export function createSourceDocumentMirrorRequest({
  workspaceRootPath,
  filePath,
  source,
  selection
}: {
  workspaceRootPath: string
  filePath: string
  source: string
  selection: SourceSelection
}): SourceDocumentMirrorRequest | null {
  if (!filePath.endsWith('.typ')) return null
  const range = createSourceRangeForSelection({
    source,
    mainFilePath: filePath,
    selection
  })
  return range ? { workspaceRootPath, filePath, source, range } : null
}

export function canResolveSourceDocumentMirror(
  state: EditorState,
  request: SourceDocumentMirrorRequest
): boolean {
  return (
    (state.mode === 'split' || state.mode === 'source') &&
    state.activeEditingSurface === 'source' &&
    state.sourceLensPreview === null &&
    state.documentNodeDragPreview === null &&
    state.documentComposition === null &&
    state.documentAnchor === null &&
    state.compileStatus === 'success' &&
    state.preview.kind === 'typst' &&
    state.preview.snapshot.sourceRevision === state.workspace.sourceRevision &&
    state.preview.snapshot.renderGeneration === state.workspace.renderGeneration &&
    request.workspaceRootPath === state.workspace.rootPath &&
    request.filePath === state.activeSourceFilePath &&
    state.workspace.files[request.filePath]?.contents === request.source
  )
}

export async function resolveSourceDocumentMirrorFeedback(
  provider: SourceDocumentMirrorProvider,
  state: EditorState,
  request: SourceDocumentMirrorRequest,
  preference: DocumentRenderedPositionPreference | null = null
): Promise<SourceDocumentMirrorFeedback> {
  if (request.range.start.offset === request.range.end.offset) {
    const positions = await provider.renderedPositionsForSourceOffset({
      workspace: createWorkspaceProviderInput(state.workspace),
      filePath: request.filePath,
      offset: request.range.start.offset
    })
    return {
      positions: prioritizeRenderedPositionsForPoint({
        positions: positions.filter((position) => position.kind === 'text'),
        preference,
        selectedRange: request.range,
        workspaceRootPath: request.workspaceRootPath,
        renderGeneration: state.workspace.renderGeneration,
        sourceRevision: state.workspace.sourceRevision
      }),
      selectionBoxes: []
    }
  }

  const selectionBoxes = await provider.renderedSelectionBoxesForSourceRange({
    workspace: createWorkspaceProviderInput(state.workspace),
    filePath: request.filePath,
    startOffset: request.range.start.offset,
    endOffset: request.range.end.offset
  })
  return {
    positions: [],
    selectionBoxes: prioritizeRenderedSelectionBoxesForPoint({
      boxes: selectionBoxes,
      preference,
      selectedRange: request.range,
      workspaceRootPath: request.workspaceRootPath,
      allowRangeTransfer: true
    })
  }
}

export function useSourceDocumentMirrorFeedback({
  documentIntelligence,
  editorState
}: {
  documentIntelligence: TylinaApi['documentIntelligence'] | undefined
  editorState: EditorState
}): {
  feedback: SourceDocumentMirrorFeedback
  revealKey: string | null
  recordSourceSelection(filePath: string, source: string, selection: SourceSelection): void
} {
  const sourceSessionKey = JSON.stringify([editorState.workspace.rootPath, editorState.workspace.mainFilePath,
    editorState.activeSourceFilePath])
  const sourceSessionRef = useRef({ key: sourceSessionKey })
  if (sourceSessionRef.current.key !== sourceSessionKey) sourceSessionRef.current = { key: sourceSessionKey }
  const sourceSession = sourceSessionRef.current
  const [recorded, setRecorded] = useState<{
    session: typeof sourceSession
    request: SourceDocumentMirrorRequest | null
  } | null>(null)
  const request = recorded?.session === sourceSession ? recorded.request : null
  const [resolved, setResolved] = useState<{
    request: SourceDocumentMirrorRequest
    documentKey: string
    feedback: SourceDocumentMirrorFeedback
  } | null>(null)
  const documentKey = JSON.stringify([editorState.workspace.rootPath, editorState.workspace.mainFilePath,
    editorState.activeSourceFilePath, editorState.workspace.sourceRevision, editorState.workspace.renderGeneration])
  const canResolve = Boolean(documentIntelligence && request && canResolveSourceDocumentMirror(editorState, request))
  const retainedPhysicalPreferenceRef =
    useRef<DocumentRenderedPositionPreference | null>(null)
  const workspaceRootPath = editorState.workspace.rootPath
  const documentPrimaryPosition = editorState.selectedRenderedPositions[0]
  const documentPrimaryBox = editorState.selectedRenderedSelectionBoxes[0]
  if (
    editorState.activeEditingSurface === 'document' &&
    editorState.selectedSourceRange &&
    (documentPrimaryPosition || documentPrimaryBox)
  ) {
    retainedPhysicalPreferenceRef.current = createDocumentFeedbackPreference({
      state: editorState,
      range: editorState.selectedSourceRange,
      position: documentPrimaryPosition,
      box: documentPrimaryBox
    })
  }

  const recordSourceSelection = useCallback((
    filePath: string,
    source: string,
    selection: SourceSelection
  ): void => {
    const request = createSourceDocumentMirrorRequest({ workspaceRootPath, filePath, source, selection })
    // Source owns the live cursor synchronously. Its compiled Document projection
    // may yield to subsequent input instead of joining every urgent cursor update.
    startTransition(() => setRecorded({ session: sourceSession, request }))
  }, [workspaceRootPath, sourceSession])

  useEffect(() => {
    if (
      !documentIntelligence ||
      !request ||
      !canResolveSourceDocumentMirror(editorState, request)
    ) {
      setResolved(null)
      return
    }

    let cancelled = false
    setResolved(null)
    void resolveSourceDocumentMirrorFeedback(
      documentIntelligence,
      editorState,
      request,
      retainedPhysicalPreferenceRef.current
    )
      .then((nextFeedback) => {
        if (cancelled) return
        setResolved({ request, documentKey, feedback: nextFeedback })
        const position = nextFeedback.positions[0]
        const box = nextFeedback.selectionBoxes[0]
        if (position || box) {
          retainedPhysicalPreferenceRef.current = createDocumentFeedbackPreference({
            state: editorState,
            range: request.range,
            position,
            box
          })
        }
      })
      .catch(() => {
        if (!cancelled) setResolved(null)
      })

    return () => {
      cancelled = true
    }
  }, [
    documentIntelligence,
    documentKey,
    request,
    editorState.mode,
    editorState.activeEditingSurface,
    editorState.compileStatus,
    editorState.preview.kind,
    editorState.preview.snapshot.sourceRevision,
    editorState.preview.snapshot.renderGeneration,
    editorState.workspace.rootPath,
    editorState.workspace.sourceRevision,
    editorState.workspace.renderGeneration,
    editorState.workspace.files
  ])

  return {
    // Layout effects run before this hook's passive cleanup. Never lend an old mapping
    // to a newly mounted main file or a different Source selection during that render.
    feedback: canResolve && resolved?.request === request && resolved.documentKey === documentKey
      ? resolved.feedback : EMPTY_SOURCE_DOCUMENT_MIRROR_FEEDBACK,
    revealKey: canResolve && request ? createSourceDocumentMirrorRevealKey(request) : null,
    recordSourceSelection
  }
}

function createDocumentFeedbackPreference({
  state,
  range,
  position,
  box
}: {
  state: EditorState
  range: SourceRange
  position?: RenderedPosition
  box?: RenderedSelectionBox
}): DocumentRenderedPositionPreference {
  return {
    workspaceRootPath: state.workspace.rootPath,
    filePath: range.filePath,
    offset: range.start.offset,
    pageIndex: position?.pageIndex ?? box!.pageIndex,
    pagePoint: position
      ? { x: position.x, y: position.y - position.height / 2 }
      : { x: box!.x + box!.width / 2, y: box!.y - box!.height / 2 },
    renderGeneration: state.workspace.renderGeneration,
    sourceRevision: state.workspace.sourceRevision
  }
}

function createSourceDocumentMirrorRevealKey(
  request: SourceDocumentMirrorRequest
): string {
  return JSON.stringify([
    'source',
    request.workspaceRootPath,
    request.filePath,
    request.range.start.offset,
    request.range.end.offset
  ])
}
