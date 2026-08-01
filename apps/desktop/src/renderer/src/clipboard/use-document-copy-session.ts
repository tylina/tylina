import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react'

import type { EditorState } from '../editor/state'
import {
  isDocumentCopySessionCurrent,
  type DocumentCopySession
} from './document-copy-model'

export function useDocumentCopySession({
  state,
  hasSourceLens
}: {
  state: EditorState
  hasSourceLens: boolean
}): {
  session: DocumentCopySession | null
  sessionRef: MutableRefObject<DocumentCopySession | null>
  updateSession(session: DocumentCopySession | null): void
} {
  const [session, setSession] = useState<DocumentCopySession | null>(null)
  const sessionRef = useRef(session)
  sessionRef.current = session
  const updateSession = useCallback((nextSession: DocumentCopySession | null) => {
    sessionRef.current = nextSession
    setSession(nextSession)
  }, [])

  useEffect(() => {
    if (
      session &&
      !isDocumentCopySessionCurrent({ session, state, hasSourceLens })
    ) {
      updateSession(null)
    }
  }, [
    hasSourceLens,
    session,
    state.activeEditingSurface,
    state.selectedSourceRange,
    state.workspace.sourceRevision,
    updateSession
  ])

  return { session, sessionRef, updateSession }
}
