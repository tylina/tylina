import { useEffect, useState } from 'react'

import type {
  DocumentBlockControlMode,
  EditorSettingsApi
} from '@tylina/editor-host/editor-settings'
import {
  createInitialDocumentBlockControlMode,
  persistDocumentBlockControlMode
} from './preferences'

export function useDocumentBlockControlMode(
  editorSettings?: EditorSettingsApi
): DocumentBlockControlMode {
  const [mode, setMode] = useState(createInitialDocumentBlockControlMode)

  useEffect(() => {
    if (!editorSettings) return
    void editorSettings
      .updateDocumentBlockControlMode(mode)
      .catch((error) => console.error('Document block control setting sync failed', error))
  }, [editorSettings, mode])

  useEffect(() => {
    if (!editorSettings) return
    return editorSettings.onDocumentBlockControlModeChange((nextMode) => {
      setMode(nextMode)
      persistDocumentBlockControlMode(nextMode)
    })
  }, [editorSettings])

  return mode
}
