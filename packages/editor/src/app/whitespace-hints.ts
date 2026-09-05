import { useEffect, useState } from 'react'

import type {
  EditorSettingsApi,
  WhitespaceHintDisplay
} from '@tylina/editor-host/editor-settings'
import {
  createInitialWhitespaceHintDisplayState,
  persistWhitespaceHintDisplayState
} from './preferences'

export function useWhitespaceHintDisplay(
  editorSettings?: EditorSettingsApi
): WhitespaceHintDisplay {
  const [display, setDisplay] = useState(createInitialWhitespaceHintDisplayState)

  useEffect(() => {
    if (!editorSettings) return
    void editorSettings
      .updateWhitespaceHintDisplay(display)
      .catch((error) => console.error('Whitespace hint setting sync failed', error))
  }, [editorSettings, display])

  useEffect(() => {
    if (!editorSettings) return
    return editorSettings.onWhitespaceHintDisplayChange((nextDisplay) => {
      setDisplay(nextDisplay)
      persistWhitespaceHintDisplayState(nextDisplay)
    })
  }, [editorSettings])

  return display
}
