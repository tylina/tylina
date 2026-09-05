import { useEffect, useState } from 'react'

import type { EditorSettingsApi } from '@tylina/editor-host/editor-settings'
import {
  createInitialSmoothCaretAnimationEnabled,
  persistSmoothCaretAnimationEnabled
} from './preferences'

export function useSmoothCaretAnimation(
  editorSettings?: EditorSettingsApi
): boolean {
  const [enabled, setEnabled] = useState(createInitialSmoothCaretAnimationEnabled)

  useEffect(() => {
    if (!editorSettings) return
    void editorSettings
      .updateSmoothCaretAnimation(enabled)
      .catch((error) => console.error('Smooth caret animation setting sync failed', error))
  }, [editorSettings, enabled])

  useEffect(() => {
    if (!editorSettings) return
    return editorSettings.onSmoothCaretAnimationChange((nextEnabled) => {
      setEnabled(nextEnabled)
      persistSmoothCaretAnimationEnabled(nextEnabled)
    })
  }, [editorSettings])

  return enabled
}
