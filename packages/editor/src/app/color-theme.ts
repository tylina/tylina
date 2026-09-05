import { useEffect, useState } from 'react'

import type {
  ColorThemePreference,
  EditorSettingsApi
} from '@tylina/editor-host/editor-settings'
import {
  createInitialColorThemePreference,
  persistColorThemePreference
} from './preferences'
import {
  applyColorTheme,
  readSystemPrefersDark,
  resolveColorTheme,
  type ResolvedColorTheme
} from './color-theme-model'

export { applyColorTheme, resolveColorTheme } from './color-theme-model'

export function useColorTheme(editorSettings?: EditorSettingsApi): {
  preference: ColorThemePreference
  resolvedTheme: ResolvedColorTheme
} {
  const [preference, setPreference] = useState(createInitialColorThemePreference)
  const [systemPrefersDark, setSystemPrefersDark] = useState(readSystemPrefersDark)
  const resolvedTheme = resolveColorTheme(preference, systemPrefersDark)

  useEffect(() => {
    applyColorTheme(resolvedTheme)
  }, [resolvedTheme])

  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!media) {
      return
    }
    const handleChange = (event: MediaQueryListEvent): void =>
      setSystemPrefersDark(event.matches)
    media.addEventListener('change', handleChange)
    return () => media.removeEventListener('change', handleChange)
  }, [])

  useEffect(() => {
    if (!editorSettings) {
      return
    }
    void editorSettings
      .updateColorTheme(preference)
      .catch((error) => console.error('Color theme setting sync failed', error))
  }, [editorSettings, preference])

  useEffect(() => {
    if (!editorSettings) {
      return
    }
    return editorSettings.onColorThemeChange((theme) => {
      setPreference(theme)
      persistColorThemePreference(theme)
    })
  }, [editorSettings])

  return { preference, resolvedTheme }
}
