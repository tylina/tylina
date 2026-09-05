import type { ColorThemePreference } from '@tylina/editor-host/editor-settings'

export type ResolvedColorTheme = 'light' | 'dark'

export const TYLINA_COLOR_THEME_CHANGED_EVENT = 'tylina:color-theme-changed'

export function resolveColorTheme(
  preference: ColorThemePreference,
  systemPrefersDark: boolean
): ResolvedColorTheme {
  return preference === 'system' ? (systemPrefersDark ? 'dark' : 'light') : preference
}

export function readSystemPrefersDark(): boolean {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false
}

export function applyColorTheme(theme: ResolvedColorTheme): void {
  document.documentElement.dataset.theme = theme
  document.documentElement.style.colorScheme = theme
  window.dispatchEvent(new CustomEvent(TYLINA_COLOR_THEME_CHANGED_EVENT, { detail: theme }))
}
