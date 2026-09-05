import {
  encodeDocumentLiteralInput,
  type WorkspaceState
} from '@tylina/document-intelligence'

import {
  createWorkspaceProviderInput,
  type EditorState
} from '../editor/state'
import { removeLastSourceGrapheme } from '../editor/source-text'
import type { SourceLensDraft } from '../source-lens/model'
import {
  createDocumentDeletionFailureLensDraft
} from './document-deletion-safety'

export interface DocumentSelectionReplacementSession {
  id: number
  inputKind: 'content' | 'inline-raw'
  filePath: string
  startOffset: number
  endOffset: number
  originalSource: string
  workspace: WorkspaceState
  typedText: string
  synchronousText: string
  requestId: number
  lensDraft: SourceLensDraft
}

export function createDocumentSelectionReplacementSession({
  id,
  state,
  text,
  inputKind = 'content',
  lensDraft: providedLensDraft
}: {
  id: number
  state: EditorState
  text: string
  inputKind?: DocumentSelectionReplacementSession['inputKind']
  lensDraft?: SourceLensDraft | null
}): DocumentSelectionReplacementSession | null {
  const selectedRange =
    state.documentComposition?.sourceRange ?? state.selectedSourceRange
  if (
    !text ||
    !selectedRange ||
    selectedRange.start.offset === selectedRange.end.offset
  ) {
    return null
  }
  const filePath = selectedRange.filePath
  const originalSource = state.workspace.files[filePath]?.contents
  if (originalSource === undefined) return null

  const lensDraft = providedLensDraft ?? createSelectionReplacementLensDraft({
    state,
    startOffset: selectedRange.start.offset,
    endOffset: selectedRange.end.offset
  })
  if (!lensDraft) return null

  return {
    id,
    inputKind,
    filePath,
    startOffset: selectedRange.start.offset,
    endOffset: selectedRange.end.offset,
    originalSource,
    workspace: createWorkspaceProviderInput(state.workspace),
    typedText: text,
    synchronousText: encodeSelectionReplacementText(inputKind, text),
    requestId: 0,
    lensDraft
  }
}

export function appendDocumentSelectionReplacementText(
  session: DocumentSelectionReplacementSession,
  text: string
): void {
  session.typedText += text
  session.synchronousText = encodeSelectionReplacementText(
    session.inputKind,
    session.typedText
  )
}

export function deleteDocumentSelectionReplacementCharacter(
  session: DocumentSelectionReplacementSession
): boolean {
  if (!session.typedText) return false
  session.typedText = removeLastSourceGrapheme(session.typedText)
  session.synchronousText = encodeSelectionReplacementText(
    session.inputKind,
    session.typedText
  )
  return true
}

export function createDocumentSelectionReplacementCandidateWorkspace(
  session: DocumentSelectionReplacementSession
): WorkspaceState {
  const file = session.workspace.files[session.filePath]!
  return {
    ...session.workspace,
    sourceRevision: session.workspace.sourceRevision + 1,
    files: {
      ...session.workspace.files,
      [session.filePath]: {
        ...file,
        contents:
          session.originalSource.slice(0, session.startOffset) +
          session.synchronousText +
          session.originalSource.slice(session.endOffset)
      }
    }
  }
}

export function documentSelectionReplacementOwnsComposition(
  session: DocumentSelectionReplacementSession,
  state: EditorState
): boolean {
  const composition = state.documentComposition
  return Boolean(
    composition &&
    composition.filePath === session.filePath &&
    composition.originalSource === session.originalSource &&
    composition.sourceRange.filePath === session.filePath &&
    composition.sourceRange.start.offset === session.startOffset &&
    composition.sourceRange.end.offset === session.endOffset &&
    composition.draftSource ===
      createDocumentSelectionReplacementCandidateWorkspace(session)
        .files[session.filePath]?.contents
  )
}

function createSelectionReplacementLensDraft({
  state,
  startOffset,
  endOffset
}: {
  state: EditorState
  startOffset: number
  endOffset: number
}): SourceLensDraft | null {
  const lensState = state.documentComposition
    ? {
        ...state,
        selectedSourceRange: state.documentComposition.sourceRange,
        selectedRenderedPositions:
          state.documentComposition.originalSelectedRenderedPositions,
        selectedRenderedSelectionBoxes:
          state.documentComposition.originalSelectedRenderedSelectionBoxes
      }
    : state
  return createDocumentDeletionFailureLensDraft({
    state: lensState,
    edit: { start: startOffset, end: endOffset }
  })
}

function encodeSelectionReplacementText(
  inputKind: DocumentSelectionReplacementSession['inputKind'],
  text: string
): string {
  return inputKind === 'inline-raw'
    ? text
    : encodeDocumentLiteralInput(text)
}
