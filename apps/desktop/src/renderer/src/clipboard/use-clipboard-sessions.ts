import type { EditorState } from '../editor/state'
import { useContentPasteSession } from '../content-import/runtime'
import { useDocumentCopySession } from './use-document-copy-session'

export function useClipboardSessions({
  state,
  hasSourceLens
}: {
  state: EditorState
  hasSourceLens: boolean
}) {
  const paste = useContentPasteSession({ state, hasSourceLens })
  const copy = useDocumentCopySession({ state, hasSourceLens })
  return {
    contentPasteSession: paste.session,
    contentPasteSessionRef: paste.sessionRef,
    updateContentPasteSession: paste.updateSession,
    documentCopySession: copy.session,
    documentCopySessionRef: copy.sessionRef,
    updateDocumentCopySession: copy.updateSession
  }
}
