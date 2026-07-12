import { describe, expect, test, vi } from 'vitest'

import {
  createColorThemeSubmenu,
  createWhitespaceHintDisplaySubmenu
} from '../../../src/main/editor/settings-menu'

describe('editor settings menu', () => {
  test('offers hidden, symbol bubble, and color bubble whitespace hint modes', () => {
    const onSetDisplay = vi.fn()
    const submenu = createWhitespaceHintDisplaySubmenu({
      selectedDisplay: 'symbol',
      onSetDisplay
    })

    expect(submenu.map((item) => item.label)).toEqual([
      'Off',
      'Bubble: Symbols',
      'Bubble: Colors'
    ])
    expect(submenu.map((item) => item.type)).toEqual(['radio', 'radio', 'radio'])
    expect(submenu.map((item) => item.checked)).toEqual([false, true, false])

    submenu[0].click?.({} as never, undefined as never, {} as never)
    submenu[2].click?.({} as never, undefined as never, {} as never)

    expect(onSetDisplay).toHaveBeenNthCalledWith(1, 'off')
    expect(onSetDisplay).toHaveBeenNthCalledWith(2, 'color')
  })

  test('offers system, light, and dark appearance modes', () => {
    const onSetTheme = vi.fn()
    const submenu = createColorThemeSubmenu({ selectedTheme: 'system', onSetTheme })

    expect(submenu.map((item) => item.label)).toEqual(['System', 'Light', 'Dark'])
    expect(submenu.map((item) => item.checked)).toEqual([true, false, false])
    submenu[2].click?.({} as never, undefined as never, {} as never)
    expect(onSetTheme).toHaveBeenCalledWith('dark')
  })
})
