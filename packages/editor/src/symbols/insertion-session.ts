import type { SymbolInsertionTarget } from './insertion-target'

interface SymbolInsertionSessionBase {
  rootPath: string
  sourceRevision: number
}

export interface CanonicalSymbolInsertionSession extends SymbolInsertionSessionBase {
  activeSurface: 'document' | 'source'
  target: SymbolInsertionTarget | null
}

export interface TransientSymbolInsertionSession extends SymbolInsertionSessionBase {
  activeSurface: 'lens' | 'preamble'
  transientSessionId: number
}

export type SymbolInsertionSession =
  | CanonicalSymbolInsertionSession
  | TransientSymbolInsertionSession

export function isTransientSymbolInsertionSession(
  session: SymbolInsertionSession
): session is TransientSymbolInsertionSession {
  return session.activeSurface === 'lens' || session.activeSurface === 'preamble'
}

export function isCurrentSymbolInsertionSession(
  session: SymbolInsertionSession | null,
  workspace: { rootPath: string; sourceRevision: number }
): session is SymbolInsertionSession {
  return Boolean(
    session &&
      session.rootPath === workspace.rootPath &&
      session.sourceRevision === workspace.sourceRevision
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
