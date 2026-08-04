import { useRef } from 'react'
import type { DocumentTarget } from '@tylina/document-intelligence'

import type { TylinaApi } from '../../../src/shared/document-intelligence'
import type { EditorState } from '../../../src/renderer/src/editor/state'
import {
  useDocumentPageInteractions,
  type DocumentPageInteractions
} from '../../../src/renderer/src/document/page-interactions'

export function PageInteractionHarness({
  stateRef,
  documentIntelligence,
  onController,
  onDocumentTargetResolved
}: {
  stateRef: { current: EditorState }
  documentIntelligence: TylinaApi['documentIntelligence']
  onController(controller: DocumentPageInteractions): void
  onDocumentTargetResolved?(target: DocumentTarget | null): void
}): null {
  const sourceLensDraftRef = useRef(null)
  const controller = useDocumentPageInteractions({
    documentIntelligence,
    editorStateRef: stateRef,
    setEditorState(update) {
      stateRef.current = typeof update === 'function' ? update(stateRef.current) : update
    },
    sourceLensDraftRef,
    onDocumentTargetResolved
  })
  onController(controller)
  return null
}
