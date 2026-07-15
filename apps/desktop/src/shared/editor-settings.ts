import type { MathConversionMode } from '@tylina/document-intelligence'

import type { LocalePreference } from './locale'

export type WhitespaceHintDisplay = 'off' | 'symbol' | 'color'
export type ColorThemePreference = 'system' | 'light' | 'dark'
export type MathConversionPreference = MathConversionMode

export const EDITOR_SETTINGS_CHANNELS = {
  setWhitespaceHintDisplay: 'tylina:editor-settings:set-whitespace-hint-display',
  updateWhitespaceHintDisplay: 'tylina:editor-settings:update-whitespace-hint-display',
  setColorTheme: 'tylina:editor-settings:set-color-theme',
  updateColorTheme: 'tylina:editor-settings:update-color-theme',
  setLocale: 'tylina:editor-settings:set-locale',
  updateLocale: 'tylina:editor-settings:update-locale',
  setMathConversion: 'tylina:editor-settings:set-math-conversion',
  updateMathConversion: 'tylina:editor-settings:update-math-conversion'
} as const

export interface EditorSettingsApi {
  updateWhitespaceHintDisplay(display: WhitespaceHintDisplay): Promise<void>
  onWhitespaceHintDisplayChange(
    handler: (display: WhitespaceHintDisplay) => void
  ): () => void
  updateColorTheme(theme: ColorThemePreference): Promise<void>
  onColorThemeChange(handler: (theme: ColorThemePreference) => void): () => void
  updateLocale(locale: LocalePreference): Promise<void>
  onLocaleChange(handler: (locale: LocalePreference) => void): () => void
  updateMathConversion(mode: MathConversionPreference): Promise<void>
  onMathConversionChange(handler: (mode: MathConversionPreference) => void): () => void
}

export function normalizeColorThemePreference(
  value: unknown
): ColorThemePreference | null {
  return value === 'system' || value === 'light' || value === 'dark' ? value : null
}

export function normalizeWhitespaceHintDisplay(
  value: unknown
): WhitespaceHintDisplay | null {
  return value === 'off' || value === 'symbol' || value === 'color' ? value : null
}

export function normalizeMathConversionPreference(
  value: unknown
): MathConversionPreference | null {
  return value === 'mitex' || value === 'native-typst' ? value : null
}
