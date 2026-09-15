import type {
  EditorSettingsApi, EditorSettingsSection, WhitespaceHintDisplay, ColorThemePreference,
  MathConversionPreference, DocumentBlockControlMode, DocumentEnterBehavior, ExternalEditAnimationMode,
  EditorTypographyPreferences
} from '@tylina/editor-host/editor-settings'
import {
  DEFAULT_EDITOR_TYPOGRAPHY_PREFERENCES,
  normalizeEditorTypographyPreferences
} from '@tylina/editor-host/editor-settings'
import type { LocalePreference } from '@tylina/editor-host/locale'
import { createEvent } from './events'

export function createBrowserSettings() {
  const show = createEvent<EditorSettingsSection>()
  const whitespace = createEvent<WhitespaceHintDisplay>()
  const theme = createEvent<ColorThemePreference>()
  const locale = createEvent<LocalePreference>()
  const math = createEvent<MathConversionPreference>()
  const block = createEvent<DocumentBlockControlMode>()
  const enter = createEvent<DocumentEnterBehavior>()
  const caret = createEvent<boolean>()
  const preamble = createEvent<boolean>()
  const external = createEvent<ExternalEditAnimationMode>()
  const typography = createEvent<EditorTypographyPreferences>()
  const change = createEvent()
  const state = {
    whitespace: 'off' as WhitespaceHintDisplay, theme: 'system' as ColorThemePreference,
    locale: 'system' as LocalePreference, math: 'native-typst' as MathConversionPreference,
    block: 'off' as DocumentBlockControlMode, enter: 'paragraph-break' as DocumentEnterBehavior,
    caret: true, automaticPreambleEntry: false,
    external: 'adaptive' as ExternalEditAnimationMode,
    typography: { ...DEFAULT_EDITOR_TYPOGRAPHY_PREFERENCES }
  }
  const update = <K extends keyof typeof state>(key: K, value: (typeof state)[K]) => {
    if (state[key] === value) return
    state[key] = value; change.emit()
  }
  const api: EditorSettingsApi = {
    async showSettings(section = 'general') { show.emit(section) }, onShowSettings: show.subscribe,
    async updateWhitespaceHintDisplay(value) { update('whitespace', value); whitespace.emit(value) }, onWhitespaceHintDisplayChange: whitespace.subscribe,
    async updateColorTheme(value) { update('theme', value); theme.emit(value) }, onColorThemeChange: theme.subscribe,
    async updateLocale(value) { update('locale', value); locale.emit(value) }, onLocaleChange: locale.subscribe,
    async updateMathConversion(value) { update('math', value); math.emit(value) }, onMathConversionChange: math.subscribe,
    async updateDocumentBlockControlMode(value) { update('block', value); block.emit(value) }, onDocumentBlockControlModeChange: block.subscribe,
    async updateDocumentEnterBehavior(value) { update('enter', value); enter.emit(value) }, onDocumentEnterBehaviorChange: enter.subscribe,
    async updateSmoothCaretAnimation(value) { update('caret', value); caret.emit(value) }, onSmoothCaretAnimationChange: caret.subscribe,
    async updateAutomaticPreambleEntry(value) { update('automaticPreambleEntry', value); preamble.emit(value) }, onAutomaticPreambleEntryChange: preamble.subscribe,
    async updateExternalEditAnimationMode(value) { update('external', value); external.emit(value) }, onExternalEditAnimationModeChange: external.subscribe,
    async updateTypographyPreferences(value) {
      const preferences = normalizeEditorTypographyPreferences(value)
      if (!preferences) throw new TypeError('Invalid editor typography preferences')
      if (JSON.stringify(state.typography) !== JSON.stringify(preferences)) {
        state.typography = preferences
        change.emit()
      }
      typography.emit({ ...preferences })
    },
    onTypographyPreferencesChange: typography.subscribe
  }
  return { api, getState: () => ({ ...state, typography: { ...state.typography } }), subscribe: change.subscribe, dispose() { [show, whitespace, theme, locale, math, block, enter, caret, preamble, external, typography, change].forEach((event) => event.clear()) } }
}
