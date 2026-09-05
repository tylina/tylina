import type {
  EditorSettingsApi, EditorSettingsSection, WhitespaceHintDisplay, ColorThemePreference,
  MathConversionPreference, DocumentBlockControlMode, DocumentEnterBehavior, ExternalEditAnimationMode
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
  const external = createEvent<ExternalEditAnimationMode>()
  const api: EditorSettingsApi = {
    async showSettings(section = 'general') { show.emit(section) }, onShowSettings: show.subscribe,
    async updateWhitespaceHintDisplay(value) { whitespace.emit(value) }, onWhitespaceHintDisplayChange: whitespace.subscribe,
    async updateColorTheme(value) { theme.emit(value) }, onColorThemeChange: theme.subscribe,
    async updateLocale(value) { locale.emit(value) }, onLocaleChange: locale.subscribe,
    async updateMathConversion(value) { math.emit(value) }, onMathConversionChange: math.subscribe,
    async updateDocumentBlockControlMode(value) { block.emit(value) }, onDocumentBlockControlModeChange: block.subscribe,
    async updateDocumentEnterBehavior(value) { enter.emit(value) }, onDocumentEnterBehaviorChange: enter.subscribe,
    async updateSmoothCaretAnimation(value) { caret.emit(value) }, onSmoothCaretAnimationChange: caret.subscribe,
    async updateExternalEditAnimationMode(value) { external.emit(value) }, onExternalEditAnimationModeChange: external.subscribe
  }
  return { api, dispose() { [show, whitespace, theme, locale, math, block, enter, caret, external].forEach((event) => event.clear()) } }
}
