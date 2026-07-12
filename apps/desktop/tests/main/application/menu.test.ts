import type { MenuItemConstructorOptions } from 'electron'
import { describe, expect, test, vi } from 'vitest'

import { createApplicationMenuTemplate } from '../../../src/main/application/menu'

describe('application menu', () => {
  test('wires template and whitespace actions into the top-level menu', () => {
    const onSetWhitespaceHintDisplay = vi.fn()
    const onSetColorTheme = vi.fn()
    const onSetLocale = vi.fn()
    const onOpenTemplateGallery = vi.fn()
    const onOpenTemplate = vi.fn()
    const onQuickExportPdf = vi.fn()
    const onOpenExportTool = vi.fn()
    const onOpenSymbolPalette = vi.fn()
    const onOpenFonts = vi.fn()
    const onOpenProfiling = vi.fn()
    const onUndo = vi.fn()
    const onRedo = vi.fn()
    const menu = createApplicationMenuTemplate({
      appName: 'Tylina',
      platform: 'linux',
      templateState: {
        version: 1,
        updatedAt: 1,
        favoriteTemplateSpecs: [],
        favoriteTemplates: [],
        recentTemplates: [
          {
            spec: '@preview/resume:1.0.0',
            name: 'resume',
            version: '1.0.0',
            description: '',
            categories: [],
            thumbnailUrl: null,
            updatedAt: 1
          }
        ]
      },
      whitespaceHintDisplay: 'symbol',
      colorTheme: 'system',
      locale: 'en',
      localePreference: 'system',
      onSetWhitespaceHintDisplay,
      onSetColorTheme,
      onSetLocale,
      onOpenTemplateGallery,
      onOpenTemplate,
      onOpenSymbolPalette,
      onOpenFonts,
      onOpenProfiling,
      onQuickExportPdf,
      onOpenExportTool,
      onUndo,
      onRedo
    })

    expect(menu.map((item) => item.label)).toEqual([
      'File',
      'Edit',
      'Templates',
      'Tools',
      'Export',
      'View',
      'Window'
    ])

    const templateItems = expectSubmenuItems(menu.find((item) => item.label === 'Templates'))
    templateItems[0].click?.({} as never, undefined as never, {} as never)
    templateItems[2].click?.({} as never, undefined as never, {} as never)
    expect(onOpenTemplateGallery).toHaveBeenCalledOnce()
    expect(onOpenTemplate).toHaveBeenCalledWith(
      expect.objectContaining({ spec: '@preview/resume:1.0.0' })
    )

    const toolItems = expectSubmenuItems(menu.find((item) => item.label === 'Tools'))
    toolItems[0].click?.({} as never, undefined as never, {} as never)
    toolItems[1].click?.({} as never, undefined as never, {} as never)
    toolItems[3].click?.({} as never, undefined as never, {} as never)
    expect(onOpenSymbolPalette).toHaveBeenCalledOnce()
    expect(onOpenFonts).toHaveBeenCalledOnce()
    expect(onOpenProfiling).toHaveBeenCalledOnce()

    const viewItems = expectSubmenuItems(menu.find((item) => item.label === 'View'))
    const appearanceSubmenu = expectSubmenuItems(viewItems[0])
    appearanceSubmenu[2].click?.({} as never, undefined as never, {} as never)
    expect(onSetColorTheme).toHaveBeenCalledWith('dark')

    const languageSubmenu = expectSubmenuItems(viewItems[1])
    languageSubmenu[2].click?.({} as never, undefined as never, {} as never)
    expect(onSetLocale).toHaveBeenCalledWith('zh-CN')

    const whitespaceItem = viewItems[3]
    const whitespaceSubmenu = expectSubmenuItems(whitespaceItem)
    whitespaceSubmenu[2].click?.({} as never, undefined as never, {} as never)
    expect(onSetWhitespaceHintDisplay).toHaveBeenCalledWith('color')

    const exportItems = expectSubmenuItems(menu.find((item) => item.label === 'Export'))
    exportItems[0].click?.({} as never, undefined as never, {} as never)
    exportItems[2].click?.({} as never, undefined as never, {} as never)
    expect(onQuickExportPdf).toHaveBeenCalledOnce()
    expect(onOpenExportTool).toHaveBeenCalledOnce()

    const editItems = expectSubmenuItems(menu.find((item) => item.label === 'Edit'))
    editItems[0].click?.({} as never, undefined as never, {} as never)
    editItems[1].click?.({} as never, undefined as never, {} as never)
    expect(editItems[0]).not.toHaveProperty('role')
    expect(editItems[1]).not.toHaveProperty('role')
    expect(onUndo).toHaveBeenCalledOnce()
    expect(onRedo).toHaveBeenCalledOnce()
  })
})

function expectSubmenuItems(
  item: MenuItemConstructorOptions | undefined
): MenuItemConstructorOptions[] {
  expect(Array.isArray(item?.submenu)).toBe(true)
  return item?.submenu as MenuItemConstructorOptions[]
}
