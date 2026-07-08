import type { MenuItemConstructorOptions } from 'electron'

import type { WhitespaceHintDisplay } from '../../shared/editor-settings'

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
