import { describe, expect, test, vi } from 'vitest'

import {
  createColorThemeSubmenu,
  createLocaleSubmenu,
  createMathConversionSubmenu,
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

  test('offers system, English, and Chinese locale modes', () => {
    const onSetLocale = vi.fn()
    const submenu = createLocaleSubmenu({ selectedLocale: 'system', onSetLocale })
    expect(submenu.map((item) => item.label)).toEqual(['System', 'English', '简体中文'])
    submenu[2].click?.({} as never, undefined as never, {} as never)
    expect(onSetLocale).toHaveBeenCalledWith('zh-CN')
  })

  test('offers native Typst before MiTeX formula conversion mode', () => {
    const onSetMode = vi.fn()
    const submenu = createMathConversionSubmenu({
      selectedMode: 'mitex',
      onSetMode
    })

    expect(submenu.map((item) => item.label)).toEqual([
      'Native Typst (Tylax)',
      'MiTeX (preserve LaTeX)'
    ])
    expect(submenu.map((item) => item.checked)).toEqual([false, true])
    submenu[0].click?.({} as never, undefined as never, {} as never)
    expect(onSetMode).toHaveBeenCalledWith('native-typst')
  })
})
