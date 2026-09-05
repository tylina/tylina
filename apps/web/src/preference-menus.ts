import type { createBrowserHost } from '@tylina/browser-host'
import { translate, type AppLocale, type TranslationKey } from '@tylina/editor-host/locale'
import type { MenuItem } from './menu'

type Browser = Awaited<ReturnType<typeof createBrowserHost>>

export function createPreferenceMenus(browser: Browser, locale: AppLocale) {
  const state = browser.settings.getState()
  const api = browser.settings.api
  const t = (key: TranslationKey) => translate(locale, key)
  const choices = <T extends string>(key: TranslationKey, selected: T,
    options: readonly (readonly [TranslationKey, T])[], update: (value: T) => Promise<void>): MenuItem => ({
      label: t(key), groups: [options.map(([label, value]) => ({
        label: t(label), checked: selected === value, action: () => { void update(value) }
      }))]
    })
  return {
    enter: choices('menu.documentEnterBehavior', state.enter, [
      ['menu.documentEnterParagraph', 'paragraph-break'], ['menu.documentEnterLine', 'line-break']
    ], api.updateDocumentEnterBehavior),
    math: choices('menu.mathConversion', state.math, [
      ['menu.mathConversionNative', 'native-typst'], ['menu.mathConversionMitex', 'mitex']
    ], api.updateMathConversion),
    view: [
      choices('menu.appearance', state.theme, [['menu.system', 'system'], ['menu.light', 'light'], ['menu.dark', 'dark']], api.updateColorTheme),
      choices('menu.language', state.locale, [['menu.system', 'system'], ['menu.english', 'en'], ['menu.chinese', 'zh-CN']], api.updateLocale),
      choices('menu.whitespace', state.whitespace, [['menu.off', 'off'], ['menu.bubbleSymbols', 'symbol'], ['menu.bubbleColors', 'color']], api.updateWhitespaceHintDisplay),
      choices('menu.blockControls', state.block, [['menu.off', 'off'], ['menu.blockControlsCaret', 'caret'],
        ['menu.blockControlsHover', 'hover'], ['menu.blockControlsHoverDelayed', 'hover-delayed']], api.updateDocumentBlockControlMode),
      { label: t('menu.smoothCaretAnimation'), checked: state.caret, action: () => { void api.updateSmoothCaretAnimation(!state.caret) } },
      choices('menu.externalEditAnimation', state.external, [['menu.off', 'off'], ['menu.externalEditAdaptive', 'adaptive'],
        ['menu.externalEditNodes', 'nodes']], api.updateExternalEditAnimationMode)
    ]
  }
}
