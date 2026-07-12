import type { MenuItemConstructorOptions } from 'electron'

import type {
  ColorThemePreference,
  WhitespaceHintDisplay
} from '../../shared/editor-settings'

export function createColorThemeSubmenu({
  selectedTheme,
  onSetTheme
}: {
  selectedTheme: ColorThemePreference
  onSetTheme: (theme: ColorThemePreference) => void
}): MenuItemConstructorOptions[] {
  return [
    {
      label: 'System',
      type: 'radio',
      checked: selectedTheme === 'system',
      click: () => onSetTheme('system')
    },
    {
      label: 'Light',
      type: 'radio',
      checked: selectedTheme === 'light',
      click: () => onSetTheme('light')
    },
    {
      label: 'Dark',
      type: 'radio',
      checked: selectedTheme === 'dark',
      click: () => onSetTheme('dark')
    }
  ]
}

export function createWhitespaceHintDisplaySubmenu({
  selectedDisplay,
  onSetDisplay
}: {
  selectedDisplay: WhitespaceHintDisplay
  onSetDisplay: (display: WhitespaceHintDisplay) => void
}): MenuItemConstructorOptions[] {
  return [
    {
      label: 'Off',
      type: 'radio',
      checked: selectedDisplay === 'off',
      click: () => onSetDisplay('off')
    },
    {
      label: 'Bubble: Symbols',
      type: 'radio',
      checked: selectedDisplay === 'symbol',
      click: () => onSetDisplay('symbol')
    },
    {
      label: 'Bubble: Colors',
      type: 'radio',
      checked: selectedDisplay === 'color',
      click: () => onSetDisplay('color')
    }
  ]
}
