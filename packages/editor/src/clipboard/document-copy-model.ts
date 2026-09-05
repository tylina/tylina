import type { EditorState } from '../editor/state'

export const DOCUMENT_COPY_CHOICES = ['exact', 'complete'] as const

export type DocumentCopyChoice = (typeof DOCUMENT_COPY_CHOICES)[number]

export interface DocumentCopyRepresentation {
  source: string
  plainText: string
}

export interface DocumentCopySession {
  filePath: string
  start: number
  end: number
  sourceRevision: number
  activeChoice: DocumentCopyChoice
  exact: DocumentCopyRepresentation
  complete: DocumentCopyRepresentation
}

export function isDocumentCopySessionCurrent({
  session,
  state,
  hasSourceLens
}: {
  session: DocumentCopySession
  state: EditorState
  hasSourceLens: boolean
}): boolean {
  const range = state.selectedSourceRange
  const file = state.workspace.files[session.filePath]
  return Boolean(
    !hasSourceLens &&
    state.activeEditingSurface === 'document' &&
    state.workspace.sourceRevision === session.sourceRevision &&
    range &&
    file &&
    range.filePath === session.filePath &&
    range.start.offset === session.start &&
    range.end.offset === session.end &&
    file.contents.slice(session.start, session.end) === session.exact.source
  )
}
