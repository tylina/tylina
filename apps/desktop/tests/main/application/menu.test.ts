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
    const onOpenQuiver = vi.fn()
    const onInsertContent = vi.fn()
    const onPasteClipboardImage = vi.fn()
    const onInsertLocalImage = vi.fn()
    const onQuickExportPdf = vi.fn()
    const onOpenExportTool = vi.fn()
    const onOpenSymbolPalette = vi.fn()
    const onOpenFonts = vi.fn()
    const onOpenProfiling = vi.fn()
    const onOpenStatistics = vi.fn()
    const onTogglePrefixArea = vi.fn()
    const onUndo = vi.fn()
    const onRedo = vi.fn()
    const onFormatDocument = vi.fn()
    const onOpenHistory = vi.fn()
    const onToggleTerminal = vi.fn()
    const onToggleTerminalMaximized = vi.fn()
    const onNewTerminal = vi.fn()
    const onCloseActiveTerminal = vi.fn()
    const onNextTerminal = vi.fn()
    const onPreviousTerminal = vi.fn()
    const onOpenAbout = vi.fn()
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
      onOpenQuiver,
      onInsertContent,
      onPasteClipboardImage,
      onInsertLocalImage,
      onOpenSymbolPalette,
      onOpenFonts,
      onOpenProfiling,
      onOpenStatistics,
      onTogglePrefixArea,
      onQuickExportPdf,
      onOpenExportTool,
      onUndo,
      onRedo,
      onFormatDocument,
      onOpenHistory,
      onToggleTerminal,
      onToggleTerminalMaximized,
      onNewTerminal,
      onCloseActiveTerminal,
      onNextTerminal,
      onPreviousTerminal,
      onOpenAbout
    })

    expect(menu.map((item) => item.label)).toEqual([
      'File',
      'Edit',
      'Insert',
      'Templates',
      'Tools',
      'Export',
      'View',
      'Terminal',
      'Window',
      'Help'
    ])

    const fileItems = expectSubmenuItems(menu.find((item) => item.label === 'File'))
    fileItems[0].click?.({} as never, undefined as never, {} as never)
    expect(onOpenHistory).toHaveBeenCalledOnce()

    const templateItems = expectSubmenuItems(menu.find((item) => item.label === 'Templates'))
    templateItems[0].click?.({} as never, undefined as never, {} as never)
    templateItems[2].click?.({} as never, undefined as never, {} as never)
    expect(onOpenTemplateGallery).toHaveBeenCalledOnce()
    expect(onOpenTemplate).toHaveBeenCalledWith(
      expect.objectContaining({ spec: '@preview/resume:1.0.0' })
    )

    const insertItems = expectSubmenuItems(menu.find((item) => item.label === 'Insert'))
    expect(insertItems.map((item) => item.label ?? item.type)).toEqual([
      'Heading',
      'Bullet List',
      'Numbered List',
      'Term List',
      'separator',
      'Paragraph Break',
      'Line Break',
      'separator',
      'Strong Emphasis',
      'Emphasis',
      'Raw Text',
      'Math',
      'separator',
      'Link',
      'Label',
      'Reference',
      'Image',
      'separator',
      'Table',
      'Quote',
      'Footnote',
      'Outline',
      'separator',
      'Symbol Picker…',
      'Commutative Diagram…'
    ])
    const headingItems = expectSubmenuItems(
      insertItems.find((item) => item.label === 'Heading')
    )
    const mathItems = expectSubmenuItems(
      insertItems.find((item) => item.label === 'Math')
    )
    headingItems[0].click?.({} as never, undefined as never, {} as never)
    mathItems[0].click?.({} as never, undefined as never, {} as never)
    insertItems.find((item) => item.label === 'Paragraph Break')
      ?.click?.({} as never, undefined as never, {} as never)
    insertItems.find((item) => item.label === 'Strong Emphasis')
      ?.click?.({} as never, undefined as never, {} as never)
    insertItems.find((item) => item.label === 'Table')
      ?.click?.({} as never, undefined as never, {} as never)
    const imageItems = expectSubmenuItems(
      insertItems.find((item) => item.label === 'Image')
    )
    expect(imageItems.map((item) => item.label)).toEqual([
      'Paste Clipboard Image',
      'Insert Local Image…'
    ])
    imageItems[0].click?.({} as never, undefined as never, {} as never)
    imageItems[1].click?.({} as never, undefined as never, {} as never)
    insertItems.find((item) => item.label === 'Symbol Picker…')
      ?.click?.({} as never, undefined as never, {} as never)
    insertItems.find((item) => item.label === 'Commutative Diagram…')
      ?.click?.({} as never, undefined as never, {} as never)
    expect(onInsertContent.mock.calls).toEqual([
      ['heading-1'],
      ['inline-math'],
      ['paragraph-break'],
      ['strong-emphasis'],
      ['table']
    ])
    expect(onOpenSymbolPalette).toHaveBeenCalledOnce()
    expect(onOpenQuiver).toHaveBeenCalledOnce()
    expect(onPasteClipboardImage).toHaveBeenCalledOnce()
    expect(onInsertLocalImage).toHaveBeenCalledOnce()

    const toolItems = expectSubmenuItems(menu.find((item) => item.label === 'Tools'))
    toolItems[0].click?.({} as never, undefined as never, {} as never)
    toolItems[2].click?.({} as never, undefined as never, {} as never)
    toolItems[3].click?.({} as never, undefined as never, {} as never)
    expect(onOpenFonts).toHaveBeenCalledOnce()
    expect(onOpenProfiling).toHaveBeenCalledOnce()
    expect(onOpenStatistics).toHaveBeenCalledOnce()

    const viewItems = expectSubmenuItems(menu.find((item) => item.label === 'View'))
    expect(viewItems[0].accelerator).toBe('CmdOrCtrl+P')
    viewItems[0].click?.({} as never, undefined as never, {} as never)
    expect(onTogglePrefixArea).toHaveBeenCalledOnce()

    const appearanceSubmenu = expectSubmenuItems(viewItems[2])
    appearanceSubmenu[2].click?.({} as never, undefined as never, {} as never)
    expect(onSetColorTheme).toHaveBeenCalledWith('dark')

    const languageSubmenu = expectSubmenuItems(viewItems[3])
    languageSubmenu[2].click?.({} as never, undefined as never, {} as never)
    expect(onSetLocale).toHaveBeenCalledWith('zh-CN')

    const whitespaceItem = viewItems[5]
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
    const formatItem = editItems.find((item) => item.label === 'Format Document')
    expect(formatItem?.accelerator).toBe('Shift+Alt+F')
    formatItem?.click?.({} as never, undefined as never, {} as never)
    expect(onFormatDocument).toHaveBeenCalledOnce()

    const terminalItems = expectSubmenuItems(menu.find((item) => item.label === 'Terminal'))
    expect(terminalItems[0].accelerator).toBe('Control+Shift+`')
    expect(terminalItems[6].accelerator).toBe('Control+`')
    expect(terminalItems[7].accelerator).toBe('Control+Shift+Q')
    terminalItems[0].click?.({} as never, undefined as never, {} as never)
    terminalItems[1].click?.({} as never, undefined as never, {} as never)
    terminalItems[3].click?.({} as never, undefined as never, {} as never)
    terminalItems[4].click?.({} as never, undefined as never, {} as never)
    terminalItems[6].click?.({} as never, undefined as never, {} as never)
    terminalItems[7].click?.({} as never, undefined as never, {} as never)
    expect(onNewTerminal).toHaveBeenCalledOnce()
    expect(onCloseActiveTerminal).toHaveBeenCalledOnce()
    expect(onPreviousTerminal).toHaveBeenCalledOnce()
    expect(onNextTerminal).toHaveBeenCalledOnce()
    expect(onToggleTerminal).toHaveBeenCalledOnce()
    expect(onToggleTerminalMaximized).toHaveBeenCalledOnce()

    const helpItems = expectSubmenuItems(menu.find((item) => item.label === 'Help'))
    helpItems[0].click?.({} as never, undefined as never, {} as never)
    expect(onOpenAbout).toHaveBeenCalledOnce()
  })
})

function expectSubmenuItems(
  item: MenuItemConstructorOptions | undefined
): MenuItemConstructorOptions[] {
  expect(Array.isArray(item?.submenu)).toBe(true)
  return item?.submenu as MenuItemConstructorOptions[]
}
