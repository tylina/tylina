import type { MathConversionMode } from '@tylina/document-intelligence'

import type { LocalePreference } from './locale'

export type WhitespaceHintDisplay = 'off' | 'symbol' | 'color'
export type ColorThemePreference = 'system' | 'light' | 'dark'
export type MathConversionPreference = MathConversionMode
export type DocumentBlockControlMode = 'caret' | 'hover' | 'hover-delayed' | 'off'
export type DocumentEnterBehavior = 'paragraph-break' | 'line-break'
export type ExternalEditAnimationMode = 'adaptive' | 'nodes' | 'off'
export interface EditorTypographyPreferences {
  uiScale: number
  sourceFontFamily: string
  terminalFontFamily: string
  sourceFontSize: number
  aiFontSize: number
}

export const DEFAULT_TERMINAL_FONT_FAMILY =
  '"SFMono-Regular", "SF Mono", Menlo, Monaco, Consolas, monospace'

export const DEFAULT_EDITOR_TYPOGRAPHY_PREFERENCES: EditorTypographyPreferences = {
  uiScale: 1,
  sourceFontFamily: '"SFMono-Regular", "Cascadia Code", "Fira Code", Menlo, monospace',
  terminalFontFamily: DEFAULT_TERMINAL_FONT_FAMILY,
  sourceFontSize: 13,
  aiFontSize: 11
}
export const MIN_EDITOR_TYPOGRAPHY_FONT_SIZE = 9
export const MAX_EDITOR_TYPOGRAPHY_FONT_SIZE = 28
export type EditorSettingsSection =
  | 'general'
  | 'editing'
  | 'preview'
  | 'files'
  | 'terminal'
  | 'agent'
  | 'integrations'
  | 'advanced'

export const DEFAULT_DOCUMENT_BLOCK_CONTROL_MODE: DocumentBlockControlMode = 'off'
export const DEFAULT_DOCUMENT_ENTER_BEHAVIOR: DocumentEnterBehavior = 'paragraph-break'
export const DEFAULT_SMOOTH_CARET_ANIMATION_ENABLED = true
export const DEFAULT_AUTOMATIC_PREAMBLE_ENTRY_ENABLED = false
export const DEFAULT_EXTERNAL_EDIT_ANIMATION_MODE: ExternalEditAnimationMode = 'adaptive'

export const EDITOR_SETTINGS_CHANNELS = {
  requestShowSettings: 'tylina:editor-settings:request-show-settings',
  showSettings: 'tylina:editor-settings:show-settings',
  setWhitespaceHintDisplay: 'tylina:editor-settings:set-whitespace-hint-display',
  updateWhitespaceHintDisplay: 'tylina:editor-settings:update-whitespace-hint-display',
  setColorTheme: 'tylina:editor-settings:set-color-theme',
  updateColorTheme: 'tylina:editor-settings:update-color-theme',
  setLocale: 'tylina:editor-settings:set-locale',
  updateLocale: 'tylina:editor-settings:update-locale',
  setMathConversion: 'tylina:editor-settings:set-math-conversion',
  updateMathConversion: 'tylina:editor-settings:update-math-conversion',
  setDocumentBlockControlMode: 'tylina:editor-settings:set-document-block-control-mode',
  updateDocumentBlockControlMode: 'tylina:editor-settings:update-document-block-control-mode',
  setDocumentEnterBehavior: 'tylina:editor-settings:set-document-enter-behavior',
  updateDocumentEnterBehavior: 'tylina:editor-settings:update-document-enter-behavior',
  setSmoothCaretAnimation: 'tylina:editor-settings:set-smooth-caret-animation',
  updateSmoothCaretAnimation: 'tylina:editor-settings:update-smooth-caret-animation',
  setAutomaticPreambleEntry: 'tylina:editor-settings:set-automatic-preamble-entry',
  updateAutomaticPreambleEntry: 'tylina:editor-settings:update-automatic-preamble-entry',
  setExternalEditAnimationMode: 'tylina:editor-settings:set-external-edit-animation-mode',
  updateExternalEditAnimationMode: 'tylina:editor-settings:update-external-edit-animation-mode',
  setTypographyPreferences: 'tylina:editor-settings:set-typography-preferences',
  updateTypographyPreferences: 'tylina:editor-settings:update-typography-preferences'
} as const

export interface EditorSettingsApi {
  showSettings(section?: EditorSettingsSection): Promise<void>
  onShowSettings(handler: (section: EditorSettingsSection) => void): () => void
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
  updateDocumentBlockControlMode(mode: DocumentBlockControlMode): Promise<void>
  onDocumentBlockControlModeChange(
    handler: (mode: DocumentBlockControlMode) => void
  ): () => void
  updateDocumentEnterBehavior(behavior: DocumentEnterBehavior): Promise<void>
  onDocumentEnterBehaviorChange(
    handler: (behavior: DocumentEnterBehavior) => void
  ): () => void
  updateSmoothCaretAnimation(enabled: boolean): Promise<void>
  onSmoothCaretAnimationChange(handler: (enabled: boolean) => void): () => void
  updateAutomaticPreambleEntry(enabled: boolean): Promise<void>
  onAutomaticPreambleEntryChange(handler: (enabled: boolean) => void): () => void
  updateExternalEditAnimationMode(mode: ExternalEditAnimationMode): Promise<void>
  onExternalEditAnimationModeChange(
    handler: (mode: ExternalEditAnimationMode) => void
  ): () => void
  updateTypographyPreferences(preferences: EditorTypographyPreferences): Promise<void>
  onTypographyPreferencesChange(
    handler: (preferences: EditorTypographyPreferences) => void
  ): () => void
}

export function normalizeEditorSettingsSection(
  value: unknown
): EditorSettingsSection {
  return value === 'editing' || value === 'preview' || value === 'files' ||
    value === 'terminal' || value === 'agent' || value === 'integrations' ||
    value === 'advanced'
    ? value
    : 'general'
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

export function normalizeDocumentBlockControlMode(
  value: unknown
): DocumentBlockControlMode | null {
  return value === 'caret' || value === 'hover' || value === 'hover-delayed' || value === 'off'
    ? value
    : null
}

export function normalizeDocumentEnterBehavior(
  value: unknown
): DocumentEnterBehavior | null {
  return value === 'paragraph-break' || value === 'line-break' ? value : null
}

export function normalizeSmoothCaretAnimation(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null
}

export function normalizeAutomaticPreambleEntry(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null
}

export function normalizeExternalEditAnimationMode(
  value: unknown
): ExternalEditAnimationMode | null {
  if (value === true) return 'adaptive'
  if (value === false) return 'off'
  return value === 'adaptive' || value === 'nodes' || value === 'off' ? value : null
}

export function normalizeEditorTypographyPreferences(
  value: unknown
): EditorTypographyPreferences | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const preferences = value as Record<string, unknown>
  const uiScale = preferences.uiScale === undefined ? 1 : preferences.uiScale
  if (typeof uiScale !== 'number' || !Number.isFinite(uiScale) || uiScale < 1 || uiScale > 1.5) return null
  const sourceFontFamily = normalizeFontFamily(preferences.sourceFontFamily)
  const terminalFontFamily = preferences.terminalFontFamily === undefined
    ? DEFAULT_TERMINAL_FONT_FAMILY
    : normalizeFontFamily(preferences.terminalFontFamily)
  const sourceFontSize = normalizeTypographyFontSize(preferences.sourceFontSize)
  const aiFontSize = normalizeTypographyFontSize(preferences.aiFontSize)
  if (sourceFontFamily === null || terminalFontFamily === null || sourceFontSize === null || aiFontSize === null) {
    return null
  }
  return { uiScale, sourceFontFamily, terminalFontFamily, sourceFontSize, aiFontSize }
}

function normalizeFontFamily(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const family = value.trim()
  if (
    family.length === 0 ||
    family.length > 256 ||
    /[\u0000-\u001f\u007f]/u.test(family)
  ) {
    return null
  }
  return family
}

function normalizeTypographyFontSize(value: unknown): number | null {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < MIN_EDITOR_TYPOGRAPHY_FONT_SIZE ||
    value > MAX_EDITOR_TYPOGRAPHY_FONT_SIZE
  ) {
    return null
  }
  return Math.round(value)
}
