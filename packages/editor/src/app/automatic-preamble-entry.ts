import { useEffect, useState } from 'react'

import type { EditorSettingsApi } from '@tylina/editor-host/editor-settings'
import {
  createInitialAutomaticPreambleEntryEnabled,
  persistAutomaticPreambleEntryEnabled
} from './preferences'

export function useAutomaticPreambleEntry(
  editorSettings?: EditorSettingsApi
): boolean {
  const [enabled, setEnabled] = useState(createInitialAutomaticPreambleEntryEnabled)

  useEffect(() => {
    if (!editorSettings) return
    void editorSettings
      .updateAutomaticPreambleEntry(enabled)
      .catch((error) => console.error('Automatic Preamble entry setting sync failed', error))
  }, [editorSettings, enabled])

  useEffect(() => {
    if (!editorSettings) return
    return editorSettings.onAutomaticPreambleEntryChange((nextEnabled) => {
      setEnabled(nextEnabled)
      persistAutomaticPreambleEntryEnabled(nextEnabled)
    })
  }, [editorSettings])

  return enabled
}
