import { useEffect, useState } from 'react'

import type { EditorSettingsApi } from '@tylina/editor-host/editor-settings'
import {
  createInitialExternalEditAnimationMode,
  persistExternalEditAnimationMode
} from './preferences'
import type { ExternalEditAnimationMode } from '@tylina/editor-host/editor-settings'

export function useExternalEditAnimationMode(
  editorSettings?: EditorSettingsApi
): ExternalEditAnimationMode {
  const [mode, setMode] = useState(createInitialExternalEditAnimationMode)

  useEffect(() => {
    if (!editorSettings) return
    void editorSettings
      .updateExternalEditAnimationMode(mode)
      .catch((error) => console.error('External edit animation setting sync failed', error))
  }, [editorSettings, mode])

  useEffect(() => {
    if (!editorSettings) return
    return editorSettings.onExternalEditAnimationModeChange((nextMode) => {
      setMode(nextMode)
      persistExternalEditAnimationMode(nextMode)
    })
  }, [editorSettings])

  return mode
}
