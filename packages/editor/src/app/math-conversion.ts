import { useCallback, useEffect, useState } from 'react'

import type {
  EditorSettingsApi,
  MathConversionPreference
} from '@tylina/editor-host/editor-settings'
import {
  createInitialMathConversionPreference,
  persistMathConversionPreference
} from './preferences'

export function useMathConversionPreference(
  editorSettings?: EditorSettingsApi
): {
  mode: MathConversionPreference
  setMode(mode: MathConversionPreference): void
} {
  const [mode, setMode] = useState(createInitialMathConversionPreference)

  useEffect(() => {
    if (!editorSettings) return
    void editorSettings
      .updateMathConversion(mode)
      .catch((error) => console.error('Math conversion setting sync failed', error))
  }, [editorSettings, mode])

  useEffect(() => {
    if (!editorSettings) return
    return editorSettings.onMathConversionChange((nextMode) => {
      setMode(nextMode)
      persistMathConversionPreference(nextMode)
    })
  }, [editorSettings])

  const updateMode = useCallback((nextMode: MathConversionPreference): void => {
    setMode(nextMode)
    persistMathConversionPreference(nextMode)
  }, [])

  return { mode, setMode: updateMode }
}
