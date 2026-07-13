import type { SymbolInsertionTarget } from './insertion-target'

export interface SymbolInsertionSession {
  activeSurface: 'document' | 'source' | 'prefix'
  rootPath: string
  sourceRevision: number
  target: SymbolInsertionTarget | null
}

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
  session: SymbolInsertionSession
  sourceRevision: number
  insertionText: string
}): SymbolInsertionSession {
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
