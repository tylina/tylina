import { useEffect, useState } from 'react'

import type {
  DocumentEnterBehavior,
  EditorSettingsApi
} from '@tylina/editor-host/editor-settings'
import {
  createInitialDocumentEnterBehavior,
  persistDocumentEnterBehavior
} from './preferences'

export function useDocumentEnterBehavior(
  editorSettings?: EditorSettingsApi
): DocumentEnterBehavior {
  const [behavior, setBehavior] = useState(createInitialDocumentEnterBehavior)

  useEffect(() => {
    if (!editorSettings) return
    void editorSettings
      .updateDocumentEnterBehavior(behavior)
      .catch((error) => console.error('Document Enter setting sync failed', error))
  }, [behavior, editorSettings])

  useEffect(() => {
    if (!editorSettings) return
    return editorSettings.onDocumentEnterBehaviorChange((nextBehavior) => {
      setBehavior(nextBehavior)
      persistDocumentEnterBehavior(nextBehavior)
    })
  }, [editorSettings])

  return behavior
}
