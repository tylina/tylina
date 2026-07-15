import { useEffect, useState } from 'react'

import type {
  EditorSettingsApi,
  MathConversionPreference
} from '../../../shared/editor-settings'
import {
  createInitialMathConversionPreference,
  persistMathConversionPreference
} from './preferences'

export function useMathConversionPreference(
  editorSettings?: EditorSettingsApi
): MathConversionPreference {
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

  return mode
}
