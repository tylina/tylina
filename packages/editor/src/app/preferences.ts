import {
  DEFAULT_DOCUMENT_BLOCK_CONTROL_MODE,
  DEFAULT_DOCUMENT_ENTER_BEHAVIOR,
  DEFAULT_AUTOMATIC_PREAMBLE_ENTRY_ENABLED,
  DEFAULT_EXTERNAL_EDIT_ANIMATION_MODE,
  DEFAULT_SMOOTH_CARET_ANIMATION_ENABLED,
  normalizeColorThemePreference,
  normalizeDocumentBlockControlMode,
  normalizeDocumentEnterBehavior,
  normalizeExternalEditAnimationMode,
  normalizeMathConversionPreference,
  normalizeSmoothCaretAnimation,
  normalizeAutomaticPreambleEntry,
  normalizeWhitespaceHintDisplay,
  type ColorThemePreference,
  type DocumentBlockControlMode,
  type DocumentEnterBehavior,
  type ExternalEditAnimationMode,
  type MathConversionPreference,
  type WhitespaceHintDisplay
} from '@tylina/editor-host/editor-settings'
import {
  normalizeLocalePreference,
  type LocalePreference
} from '@tylina/editor-host/locale'

export const WORKSPACE_SIDEBAR_COLLAPSED_STORAGE_KEY =
  'tylina.workspaceSidebarCollapsed'
export const WHITESPACE_HINT_DISPLAY_STORAGE_KEY = 'tylina.whitespaceHintDisplay'
export const COLOR_THEME_STORAGE_KEY = 'tylina.colorTheme'
export const LOCALE_STORAGE_KEY = 'tylina.locale'
export const MATH_CONVERSION_STORAGE_KEY = 'tylina.mathConversion'
export const DOCUMENT_BLOCK_CONTROL_MODE_STORAGE_KEY = 'tylina.documentBlockControlMode'
export const DOCUMENT_ENTER_BEHAVIOR_STORAGE_KEY = 'tylina.documentEnterBehavior'
export const SMOOTH_CARET_ANIMATION_STORAGE_KEY = 'tylina.smoothCaretAnimation'
export const AUTOMATIC_PREAMBLE_ENTRY_STORAGE_KEY = 'tylina.automaticPreambleEntry'
export const EXTERNAL_EDIT_ANIMATION_STORAGE_KEY = 'tylina.externalEditAnimation'

export function createInitialLocalePreference(): LocalePreference {
  try {
    return normalizeLocalePreference(window.localStorage.getItem(LOCALE_STORAGE_KEY)) ?? 'system'
  } catch {
    return 'system'
  }
}

export function persistLocalePreference(locale: LocalePreference): void {
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale)
  } catch {
    // localStorage can be unavailable in constrained renderer environments.
  }
}

export function createInitialColorThemePreference(): ColorThemePreference {
  try {
    return (
      normalizeColorThemePreference(window.localStorage.getItem(COLOR_THEME_STORAGE_KEY)) ??
      'system'
    )
  } catch {
    return 'system'
  }
}

export function persistColorThemePreference(theme: ColorThemePreference): void {
  try {
    window.localStorage.setItem(COLOR_THEME_STORAGE_KEY, theme)
  } catch {
    // localStorage can be unavailable in constrained renderer environments.
  }
}

export function createInitialWorkspaceSidebarCollapsedState(): boolean {
  try {
    const storedIsCollapsed = window.localStorage.getItem(
      WORKSPACE_SIDEBAR_COLLAPSED_STORAGE_KEY
    )

    if (storedIsCollapsed === 'false') {
      return false
    }

    if (storedIsCollapsed === 'true') {
      return true
    }
  } catch {
    return true
  }

  return true
}

export function persistWorkspaceSidebarCollapsedState(isCollapsed: boolean): void {
  try {
    window.localStorage.setItem(
      WORKSPACE_SIDEBAR_COLLAPSED_STORAGE_KEY,
      String(isCollapsed)
    )
  } catch {
    // localStorage can be unavailable in constrained renderer environments.
  }
}

export function createInitialWhitespaceHintDisplayState(): WhitespaceHintDisplay {
  try {
    return (
      normalizeWhitespaceHintDisplay(
        window.localStorage.getItem(WHITESPACE_HINT_DISPLAY_STORAGE_KEY)
      ) ?? 'symbol'
    )
  } catch {
    return 'symbol'
  }
}

export function persistWhitespaceHintDisplayState(
  display: WhitespaceHintDisplay
): void {
  try {
    window.localStorage.setItem(WHITESPACE_HINT_DISPLAY_STORAGE_KEY, display)
  } catch {
    // localStorage can be unavailable in constrained renderer environments.
  }
}

export function createInitialDocumentBlockControlMode(): DocumentBlockControlMode {
  try {
    return normalizeDocumentBlockControlMode(
      window.localStorage.getItem(DOCUMENT_BLOCK_CONTROL_MODE_STORAGE_KEY)
    ) ?? DEFAULT_DOCUMENT_BLOCK_CONTROL_MODE
  } catch {
    return DEFAULT_DOCUMENT_BLOCK_CONTROL_MODE
  }
}

export function persistDocumentBlockControlMode(
  mode: DocumentBlockControlMode
): void {
  try {
    window.localStorage.setItem(DOCUMENT_BLOCK_CONTROL_MODE_STORAGE_KEY, mode)
  } catch {
    // localStorage can be unavailable in constrained renderer environments.
  }
}

export function createInitialDocumentEnterBehavior(): DocumentEnterBehavior {
  try {
    return normalizeDocumentEnterBehavior(
      window.localStorage.getItem(DOCUMENT_ENTER_BEHAVIOR_STORAGE_KEY)
    ) ?? DEFAULT_DOCUMENT_ENTER_BEHAVIOR
  } catch {
    return DEFAULT_DOCUMENT_ENTER_BEHAVIOR
  }
}

export function persistDocumentEnterBehavior(
  behavior: DocumentEnterBehavior
): void {
  try {
    window.localStorage.setItem(DOCUMENT_ENTER_BEHAVIOR_STORAGE_KEY, behavior)
  } catch {
    // localStorage can be unavailable in constrained renderer environments.
  }
}

export function createInitialSmoothCaretAnimationEnabled(): boolean {
  try {
    return normalizeSmoothCaretAnimation(
      parseStoredBoolean(window.localStorage.getItem(SMOOTH_CARET_ANIMATION_STORAGE_KEY))
    ) ?? DEFAULT_SMOOTH_CARET_ANIMATION_ENABLED
  } catch {
    return DEFAULT_SMOOTH_CARET_ANIMATION_ENABLED
  }
}

export function persistSmoothCaretAnimationEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(SMOOTH_CARET_ANIMATION_STORAGE_KEY, String(enabled))
  } catch {
    // localStorage can be unavailable in constrained renderer environments.
  }
}

export function createInitialAutomaticPreambleEntryEnabled(): boolean {
  try {
    return normalizeAutomaticPreambleEntry(
      parseStoredBoolean(window.localStorage.getItem(AUTOMATIC_PREAMBLE_ENTRY_STORAGE_KEY))
    ) ?? DEFAULT_AUTOMATIC_PREAMBLE_ENTRY_ENABLED
  } catch {
    return DEFAULT_AUTOMATIC_PREAMBLE_ENTRY_ENABLED
  }
}

export function persistAutomaticPreambleEntryEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(AUTOMATIC_PREAMBLE_ENTRY_STORAGE_KEY, String(enabled))
  } catch {
    // localStorage can be unavailable in constrained renderer environments.
  }
}

export function createInitialExternalEditAnimationMode(): ExternalEditAnimationMode {
  try {
    return normalizeExternalEditAnimationMode(
      readStoredExternalEditAnimationValue(
        window.localStorage.getItem(EXTERNAL_EDIT_ANIMATION_STORAGE_KEY)
      )
    ) ?? DEFAULT_EXTERNAL_EDIT_ANIMATION_MODE
  } catch {
    return DEFAULT_EXTERNAL_EDIT_ANIMATION_MODE
  }
}

export function persistExternalEditAnimationMode(mode: ExternalEditAnimationMode): void {
  try {
    window.localStorage.setItem(EXTERNAL_EDIT_ANIMATION_STORAGE_KEY, mode)
  } catch {
    // localStorage can be unavailable in constrained renderer environments.
  }
}

function readStoredExternalEditAnimationValue(value: string | null): unknown {
  if (value === 'true') return true
  if (value === 'false') return false
  return value
}

export function createInitialMathConversionPreference(): MathConversionPreference {
  try {
    return (
      normalizeMathConversionPreference(
        window.localStorage.getItem(MATH_CONVERSION_STORAGE_KEY)
      ) ?? 'native-typst'
    )
  } catch {
    return 'native-typst'
  }
}

export function persistMathConversionPreference(
  mode: MathConversionPreference
): void {
  try {
    window.localStorage.setItem(MATH_CONVERSION_STORAGE_KEY, mode)
  } catch {
    // localStorage can be unavailable in constrained renderer environments.
  }
}

function parseStoredBoolean(value: string | null): boolean | null {
  if (value === 'true') return true
  if (value === 'false') return false
  return null
}
