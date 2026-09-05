import type { MenuItemConstructorOptions } from 'electron'

import type {
  ColorThemePreference,
  DocumentBlockControlMode,
  DocumentEnterBehavior,
  ExternalEditAnimationMode,
  MathConversionPreference,
  WhitespaceHintDisplay
} from '@tylina/editor-host/editor-settings'
import {
  translate,
  type AppLocale,
  type LocalePreference
} from '@tylina/editor-host/locale'

export function createColorThemeSubmenu({
  selectedTheme,
  onSetTheme,
  locale = 'en'
}: {
  selectedTheme: ColorThemePreference
  onSetTheme: (theme: ColorThemePreference) => void
  locale?: AppLocale
}): MenuItemConstructorOptions[] {
  return [
    {
      label: translate(locale, 'menu.system'),
      type: 'radio',
      checked: selectedTheme === 'system',
      click: () => onSetTheme('system')
    },
    {
      label: translate(locale, 'menu.light'),
      type: 'radio',
      checked: selectedTheme === 'light',
      click: () => onSetTheme('light')
    },
    {
      label: translate(locale, 'menu.dark'),
      type: 'radio',
      checked: selectedTheme === 'dark',
      click: () => onSetTheme('dark')
    }
  ]
}

export function createLocaleSubmenu({
  selectedLocale,
  onSetLocale,
  locale = 'en'
}: {
  selectedLocale: LocalePreference
  onSetLocale: (locale: LocalePreference) => void
  locale?: AppLocale
}): MenuItemConstructorOptions[] {
  return [
    {
      label: translate(locale, 'menu.system'),
      type: 'radio',
      checked: selectedLocale === 'system',
      click: () => onSetLocale('system')
    },
    {
      label: translate(locale, 'menu.english'),
      type: 'radio',
      checked: selectedLocale === 'en',
      click: () => onSetLocale('en')
    },
    {
      label: translate(locale, 'menu.chinese'),
      type: 'radio',
      checked: selectedLocale === 'zh-CN',
      click: () => onSetLocale('zh-CN')
    }
  ]
}

export function createWhitespaceHintDisplaySubmenu({
  selectedDisplay,
  onSetDisplay,
  locale = 'en'
}: {
  selectedDisplay: WhitespaceHintDisplay
  onSetDisplay: (display: WhitespaceHintDisplay) => void
  locale?: AppLocale
}): MenuItemConstructorOptions[] {
  return [
    {
      label: translate(locale, 'menu.off'),
      type: 'radio',
      checked: selectedDisplay === 'off',
      click: () => onSetDisplay('off')
    },
    {
      label: translate(locale, 'menu.bubbleSymbols'),
      type: 'radio',
      checked: selectedDisplay === 'symbol',
      click: () => onSetDisplay('symbol')
    },
    {
      label: translate(locale, 'menu.bubbleColors'),
      type: 'radio',
      checked: selectedDisplay === 'color',
      click: () => onSetDisplay('color')
    }
  ]
}

export function createMathConversionSubmenu({
  selectedMode,
  onSetMode,
  locale = 'en'
}: {
  selectedMode: MathConversionPreference
  onSetMode: (mode: MathConversionPreference) => void
  locale?: AppLocale
}): MenuItemConstructorOptions[] {
  return [
    {
      label: translate(locale, 'menu.mathConversionNative'),
      type: 'radio',
      checked: selectedMode === 'native-typst',
      click: () => onSetMode('native-typst')
    },
    {
      label: translate(locale, 'menu.mathConversionMitex'),
      type: 'radio',
      checked: selectedMode === 'mitex',
      click: () => onSetMode('mitex')
    }
  ]
}

export function createDocumentBlockControlModeSubmenu({
  selectedMode,
  onSetMode,
  locale = 'en'
}: {
  selectedMode: DocumentBlockControlMode
  onSetMode: (mode: DocumentBlockControlMode) => void
  locale?: AppLocale
}): MenuItemConstructorOptions[] {
  return [
    {
      label: translate(locale, 'menu.off'),
      type: 'radio',
      checked: selectedMode === 'off',
      click: () => onSetMode('off')
    },
    {
      label: translate(locale, 'menu.blockControlsCaret'),
      type: 'radio',
      checked: selectedMode === 'caret',
      click: () => onSetMode('caret')
    },
    {
      label: translate(locale, 'menu.blockControlsHover'),
      type: 'radio',
      checked: selectedMode === 'hover',
      click: () => onSetMode('hover')
    },
    {
      label: translate(locale, 'menu.blockControlsHoverDelayed'),
      type: 'radio',
      checked: selectedMode === 'hover-delayed',
      click: () => onSetMode('hover-delayed')
    }
  ]
}

export function createDocumentEnterBehaviorSubmenu({
  selectedBehavior,
  onSetBehavior,
  locale = 'en'
}: {
  selectedBehavior: DocumentEnterBehavior
  onSetBehavior: (behavior: DocumentEnterBehavior) => void
  locale?: AppLocale
}): MenuItemConstructorOptions[] {
  return [
    {
      label: translate(locale, 'menu.documentEnterParagraph'),
      type: 'radio',
      checked: selectedBehavior === 'paragraph-break',
      click: () => onSetBehavior('paragraph-break')
    },
    {
      label: translate(locale, 'menu.documentEnterLine'),
      type: 'radio',
      checked: selectedBehavior === 'line-break',
      click: () => onSetBehavior('line-break')
    }
  ]
}

export function createExternalEditAnimationModeSubmenu({
  selectedMode,
  onSetMode,
  locale = 'en'
}: {
  selectedMode: ExternalEditAnimationMode
  onSetMode: (mode: ExternalEditAnimationMode) => void
  locale?: AppLocale
}): MenuItemConstructorOptions[] {
  return [
    {
      label: translate(locale, 'menu.externalEditAdaptive'),
      type: 'radio',
      checked: selectedMode === 'adaptive',
      click: () => onSetMode('adaptive')
    },
    {
      label: translate(locale, 'menu.externalEditNodes'),
      type: 'radio',
      checked: selectedMode === 'nodes',
      click: () => onSetMode('nodes')
    },
    {
      label: translate(locale, 'menu.off'),
      type: 'radio',
      checked: selectedMode === 'off',
      click: () => onSetMode('off')
    }
  ]
}
