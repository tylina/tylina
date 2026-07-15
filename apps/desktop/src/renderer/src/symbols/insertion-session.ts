import type { SymbolInsertionTarget } from './insertion-target'

interface SymbolInsertionSessionBase {
  rootPath: string
  sourceRevision: number
}

export interface CanonicalSymbolInsertionSession extends SymbolInsertionSessionBase {
  activeSurface: 'document' | 'source' | 'prefix'
  target: SymbolInsertionTarget | null
}

export interface LensSymbolInsertionSession extends SymbolInsertionSessionBase {
  activeSurface: 'lens'
  lensSessionId: number
  value: string
  selection: { start: number; end: number } | null
}

export type SymbolInsertionSession =
  | CanonicalSymbolInsertionSession
  | LensSymbolInsertionSession

export function isCurrentSymbolInsertionSession(
  session: SymbolInsertionSession | null,
  workspace: { rootPath: string; revision: number }
): session is SymbolInsertionSession {
  return Boolean(
      session &&
      session.rootPath === workspace.rootPath &&
      session.sourceRevision === workspace.revision
  )
}

export function advanceSymbolInsertionSession({
  session,
  sourceRevision,
  insertionText
}: {
  session: CanonicalSymbolInsertionSession
  sourceRevision: number
  insertionText: string
}): CanonicalSymbolInsertionSession {
  const target = session.target
  if (!target) {
    return { ...session, sourceRevision }
  }

  const nextOffset = target.startOffset + insertionText.length
  return {
    ...session,
    sourceRevision,
    target: {
      filePath: target.filePath,
      startOffset: nextOffset,
      endOffset: nextOffset
    }
  }
}
