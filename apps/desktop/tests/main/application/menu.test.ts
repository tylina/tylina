import type { MenuItemConstructorOptions } from 'electron'
import { describe, expect, test, vi } from 'vitest'

import {
  createApplicationMenuTemplate,
  createApplicationMenuTopLevelLabel
} from '../../../src/main/application/menu'

describe('application menu', () => {
  test('adds Windows and Linux mnemonics without changing macOS menu labels', () => {
    expect(createApplicationMenuTopLevelLabel('File', 'F', 'win32')).toBe('&File')
    expect(createApplicationMenuTopLevelLabel('Format', 'O', 'linux')).toBe('F&ormat')
    expect(createApplicationMenuTopLevelLabel('文件', 'F', 'win32')).toBe('文件(&F)')
    expect(createApplicationMenuTopLevelLabel('File', 'F', 'darwin')).toBe('File')
  })

  test('wires template and whitespace actions into the top-level menu', () => {
    const onSetWhitespaceHintDisplay = vi.fn()
    const onSetDocumentBlockControlMode = vi.fn()
    const onSetDocumentEnterBehavior = vi.fn()
    const onSetSmoothCaretAnimation = vi.fn()
    const onSetExternalEditAnimationMode = vi.fn()
    const onSetColorTheme = vi.fn()
    const onSetMathConversion = vi.fn()
    const onSetLocale = vi.fn()
    const onOpenSettings = vi.fn()
    const onOpenTemplateGallery = vi.fn()
    const onOpenTemplate = vi.fn()
    const onOpenQuiver = vi.fn()
    const onOpenMathEditor = vi.fn()
    const onOpenTableEditor = vi.fn()
    const onOpenMermaidEditor = vi.fn()
    const onOpenQuickInsert = vi.fn()
    const onOpenDocumentReuse = vi.fn()
    const onOpenPackagePrefix = vi.fn()
    const onOpenTheoremInsertion = vi.fn()
    const onOpenDocumentSetup = vi.fn()
    const onInsertContent = vi.fn()
    const onPasteClipboardImage = vi.fn()
    const onInsertLocalImage = vi.fn()
    const onQuickExportPdf = vi.fn()
    const onQuickExportPptx = vi.fn()
    const onOpenExportTool = vi.fn()
    const onOpenImportTool = vi.fn()
    const onOpenSymbolPalette = vi.fn()
    const onOpenAgent = vi.fn()
    const onOpenFonts = vi.fn()
    const onOpenProfiling = vi.fn()
    const onOpenStatistics = vi.fn()
    const onTogglePreambleArea = vi.fn()
    const onUndo = vi.fn()
    const onRedo = vi.fn()
    const onSelectAll = vi.fn()
    const onFind = vi.fn()
    const onFindNext = vi.fn()
    const onFindPrevious = vi.fn()
    const onPaste = vi.fn()
    const onFormat = vi.fn()
    const onFormatDocument = vi.fn()
    const onOpenHistory = vi.fn()
    const onSetSplitView = vi.fn()
    const onSetSlidesMode = vi.fn()
    const onSetSidebarVisible = vi.fn()
    const onShowNodes = vi.fn()
    const onSetAgentVisible = vi.fn()
    const onSetTerminalVisible = vi.fn()
    const onOpenPresenter = vi.fn()
    const onToggleTerminalMaximized = vi.fn()
    const onNewTerminal = vi.fn()
    const onCloseActiveTerminal = vi.fn()
    const onNextTerminal = vi.fn()
    const onPreviousTerminal = vi.fn()
    const onOpenHelpDocument = vi.fn()
    const onOpenWebsite = vi.fn()
    const onOpenFeedback = vi.fn()
    const onOpenAbout = vi.fn()
    const onNewDraft = vi.fn()
    const onOpenWorkspaceItem = vi.fn()
    const onOpenRecentEntry = vi.fn()
    const onSaveWorkspace = vi.fn()
    const onSaveWorkspaceAs = vi.fn()
    const menu = createApplicationMenuTemplate({
      appName: 'Tylina',
      platform: 'win32',
      templateState: {
        version: 1,
        updatedAt: 1,
        favoriteTemplateSpecs: [],
        favoriteTemplates: [],
        recentTemplates: [
          {
            source: 'typst-universe',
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
      documentBlockControlMode: 'caret',
      documentEnterBehavior: 'paragraph-break',
      smoothCaretAnimationEnabled: true,
      externalEditAnimationMode: 'adaptive',
      colorTheme: 'system',
      mathConversion: 'mitex',
      locale: 'en',
      localePreference: 'system',
      displayState: {
        splitView: false,
        slidesMode: false,
        sidebarVisible: true,
        agentVisible: false,
        terminalVisible: false
      },
      fileState: { canSave: true, canShowHistory: true, recentEntries: [] },
      quickPptxAvailable: true,
      onSetWhitespaceHintDisplay,
      onSetDocumentBlockControlMode,
      onSetDocumentEnterBehavior,
      onSetSmoothCaretAnimation,
      onSetExternalEditAnimationMode,
      onSetColorTheme,
      onSetMathConversion,
      onSetLocale,
      onOpenSettings,
      onOpenTemplateGallery,
      onOpenTemplate,
      onOpenQuiver,
      onOpenMathEditor,
      onOpenTableEditor,
      onOpenMermaidEditor,
      onOpenQuickInsert,
      onOpenDocumentReuse,
      onOpenPackagePrefix,
      onOpenTheoremInsertion,
      onOpenDocumentSetup,
      onInsertContent,
      onPasteClipboardImage,
      onInsertLocalImage,
      onOpenSymbolPalette,
      onOpenAgent,
      onOpenFonts,
      onOpenProfiling,
      onOpenStatistics,
      onTogglePreambleArea,
      onSetSplitView,
      onSetSlidesMode,
      onSetSidebarVisible,
      onShowNodes,
      onSetAgentVisible,
      onSetTerminalVisible,
      onOpenPresenter,
      onQuickExportPdf,
      onQuickExportPptx,
      onOpenExportTool,
      onOpenImportTool,
      onNewDraft,
      onOpenWorkspaceItem,
      onOpenRecentEntry,
      onSaveWorkspace,
      onSaveWorkspaceAs,
      onUndo,
      onRedo,
      onSelectAll,
      onFind,
      onFindNext,
      onFindPrevious,
      onPaste,
      onFormat,
      onFormatDocument,
      onOpenHistory,
      onToggleTerminalMaximized,
      onNewTerminal,
      onCloseActiveTerminal,
      onNextTerminal,
      onPreviousTerminal,
      onOpenHelpDocument,
      onOpenWebsite,
      onOpenFeedback,
      onOpenAbout
    })

    expect(menu.map((item) => item.label)).toEqual([
      '&File',
      '&Edit',
      'F&ormat',
      '&Insert',
      'Te&mplates',
      '&Tools',
      '&Display',
      '&Window',
      '&Help'
    ])

    const fileItems = expectSubmenuItems(menu.find((item) => item.label === '&File'))
    fileItems.find((item) => item.label === 'Open Typst File…')
      ?.click?.({} as never, undefined as never, {} as never)
    fileItems.find((item) => item.label === 'Open Folder…')
      ?.click?.({} as never, undefined as never, {} as never)
    expect(onOpenWorkspaceItem).toHaveBeenNthCalledWith(1, 'file')
    expect(onOpenWorkspaceItem).toHaveBeenNthCalledWith(2, 'workspace')
    expect(fileItems.at(-1)?.role).toBe('quit')
    const settingsItem = fileItems.find((item) => item.label === 'Settings…')
    settingsItem?.click?.({} as never, undefined as never, {} as never)
    expect(settingsItem?.accelerator).toBe('CmdOrCtrl+,')
    expect(onOpenSettings).toHaveBeenCalledOnce()
    const historyItem = fileItems.find((item) => item.label === 'Version History…')
    historyItem?.click?.({} as never, undefined as never, {} as never)
    expect(historyItem?.enabled).toBe(true)
    expect(onOpenHistory).toHaveBeenCalledOnce()
    fileItems.find((item) => item.label === 'Import Content…')
      ?.click?.({} as never, undefined as never, {} as never)
    expect(onOpenImportTool).toHaveBeenCalledOnce()
    const exportItems = expectSubmenuItems(
      fileItems.find((item) => item.label === 'Export')
    )
    expect(exportItems.map((item) => item.label ?? item.type)).toEqual([
      'Export as PDF',
      'Export as PPTX',
      'separator',
      'Export Tool…'
    ])
    exportItems[0].click?.({} as never, undefined as never, {} as never)
    exportItems[1].click?.({} as never, undefined as never, {} as never)
    exportItems[3].click?.({} as never, undefined as never, {} as never)
    expect(onQuickExportPdf).toHaveBeenCalledOnce()
    expect(onQuickExportPptx).toHaveBeenCalledOnce()
    expect(onOpenExportTool).toHaveBeenCalledOnce()

    const templateItems = expectSubmenuItems(menu.find((item) => item.label === 'Te&mplates'))
    templateItems[0].click?.({} as never, undefined as never, {} as never)
    templateItems[2].click?.({} as never, undefined as never, {} as never)
    expect(onOpenTemplateGallery).toHaveBeenCalledOnce()
    expect(onOpenTemplate).toHaveBeenCalledWith(
      expect.objectContaining({ spec: '@preview/resume:1.0.0' })
    )

    const insertItems = expectSubmenuItems(menu.find((item) => item.label === '&Insert'))
    expect(insertItems.map((item) => item.label ?? item.type)).toEqual([
      'Quick Insert…',
      'Reuse from This Document…',
      'Package Preamble…',
      'separator',
      'Heading',
      'Bullet List',
      'Numbered List',
      'Term List',
      'separator',
      'Paragraph Break',
      'Line Break',
      'Page Break',
      'Math',
      'Formula Conversion',
      'separator',
      'Link',
      'Label',
      'Reference',
      'Image',
      'separator',
      'Table',
      'Quote',
      'Footnote',
      'Theorem Environments…',
      'Outline',
      'separator',
      'Symbol Picker…',
      'Commutative Diagram…',
      'Mermaid Diagram…'
    ])
    const quickInsertItem = insertItems[0]
    expect(quickInsertItem.accelerator).toBe('CmdOrCtrl+Shift+I')
    quickInsertItem.click?.({} as never, undefined as never, {} as never)
    insertItems.find((item) => item.label === 'Reuse from This Document…')
      ?.click?.({} as never, undefined as never, {} as never)
    insertItems.find((item) => item.label === 'Package Preamble…')
      ?.click?.({} as never, undefined as never, {} as never)
    const headingItems = expectSubmenuItems(
      insertItems.find((item) => item.label === 'Heading')
    )
    const mathItems = expectSubmenuItems(
      insertItems.find((item) => item.label === 'Math')
    )
    headingItems[0].click?.({} as never, undefined as never, {} as never)
    mathItems[0].click?.({} as never, undefined as never, {} as never)
    mathItems[3].click?.({} as never, undefined as never, {} as never)
    insertItems.find((item) => item.label === 'Paragraph Break')
      ?.click?.({} as never, undefined as never, {} as never)
    insertItems.find((item) => item.label === 'Page Break')
      ?.click?.({} as never, undefined as never, {} as never)
    const tableItems = expectSubmenuItems(insertItems.find((item) => item.label === 'Table'))
    tableItems[0].click?.({} as never, undefined as never, {} as never)
    tableItems[1].click?.({} as never, undefined as never, {} as never)
    const imageItems = expectSubmenuItems(
      insertItems.find((item) => item.label === 'Image')
    )
    expect(imageItems.map((item) => item.label)).toEqual([
      'Paste Clipboard Image',
      'Insert Local Image…'
    ])
    imageItems[0].click?.({} as never, undefined as never, {} as never)
    imageItems[1].click?.({} as never, undefined as never, {} as never)
    const symbolPickerItem = insertItems.find((item) => item.label === 'Symbol Picker…')
    expect(symbolPickerItem?.accelerator).toBe('CmdOrCtrl+Shift+P')
    symbolPickerItem?.click?.({} as never, undefined as never, {} as never)
    insertItems.find((item) => item.label === 'Commutative Diagram…')
      ?.click?.({} as never, undefined as never, {} as never)
    insertItems.find((item) => item.label === 'Mermaid Diagram…')
      ?.click?.({} as never, undefined as never, {} as never)
    insertItems.find((item) => item.label === 'Theorem Environments…')
      ?.click?.({} as never, undefined as never, {} as never)
    expect(onInsertContent.mock.calls).toEqual([
      ['heading-1'],
      ['inline-math'],
      ['paragraph-break'],
      ['page-break'],
      ['table']
    ])
    expect(onOpenSymbolPalette).toHaveBeenCalledOnce()
    expect(onOpenQuiver).toHaveBeenCalledOnce()
    expect(onOpenMermaidEditor).toHaveBeenCalledOnce()
    expect(onOpenMathEditor).toHaveBeenCalledOnce()
    expect(onOpenTableEditor).toHaveBeenCalledOnce()
    expect(onOpenQuickInsert).toHaveBeenCalledOnce()
    expect(onOpenDocumentReuse).toHaveBeenCalledOnce()
    expect(onOpenPackagePrefix).toHaveBeenCalledOnce()
    expect(onOpenTheoremInsertion).toHaveBeenCalledOnce()
    expect(onPasteClipboardImage).toHaveBeenCalledOnce()
    expect(onInsertLocalImage).toHaveBeenCalledOnce()

    const toolItems = expectSubmenuItems(menu.find((item) => item.label === '&Tools'))
    toolItems[0].click?.({} as never, undefined as never, {} as never)
    toolItems[2].click?.({} as never, undefined as never, {} as never)
    toolItems[4].click?.({} as never, undefined as never, {} as never)
    toolItems[5].click?.({} as never, undefined as never, {} as never)
    expect(toolItems[0]).toMatchObject({
      label: 'Agent Task…',
      accelerator: 'CmdOrCtrl+Shift+A'
    })
    expect(onOpenAgent).toHaveBeenCalledOnce()
    expect(onOpenFonts).toHaveBeenCalledOnce()
    expect(onOpenProfiling).toHaveBeenCalledOnce()
    expect(onOpenStatistics).toHaveBeenCalledOnce()

    const displayItems = expectSubmenuItems(menu.find((item) => item.label === '&Display'))
    expect(displayItems.slice(0, 5).map((item) => ({
      label: item.label,
      type: item.type,
      checked: item.checked
    }))).toEqual([
      { label: 'Split View', type: 'checkbox', checked: false },
      { label: 'Sidebar', type: 'checkbox', checked: true },
      { label: 'Nodes', type: undefined, checked: undefined },
      { label: 'Agent', type: 'checkbox', checked: false },
      { label: 'Terminal', type: undefined, checked: undefined }
    ])
    displayItems[0].click?.({ checked: true } as never, undefined as never, {} as never)
    displayItems[1].click?.({ checked: false } as never, undefined as never, {} as never)
    expect(onSetSplitView).toHaveBeenCalledWith(true)
    expect(onSetSidebarVisible).toHaveBeenCalledWith(false)
    expect(displayItems[2].accelerator).toBe('CmdOrCtrl+Shift+N')
    displayItems[2].click?.({} as never, undefined as never, {} as never)
    expect(onShowNodes).toHaveBeenCalledOnce()
    displayItems[3].click?.({ checked: true } as never, undefined as never, {} as never)
    expect(onSetAgentVisible).toHaveBeenCalledWith(true)

    const terminalItems = expectSubmenuItems(displayItems[4])
    expect(terminalItems[0]).toMatchObject({
      label: 'Show Terminal',
      type: 'checkbox',
      checked: false,
      accelerator: 'Control+`'
    })
    terminalItems[0].click?.({ checked: true } as never, undefined as never, {} as never)
    expect(onSetTerminalVisible).toHaveBeenCalledWith(true)
    expect(terminalItems[2].accelerator).toBe('Control+Shift+`')
    expect(terminalItems[8].accelerator).toBe('Control+Shift+Q')
    terminalItems[2].click?.({} as never, undefined as never, {} as never)
    terminalItems[3].click?.({} as never, undefined as never, {} as never)
    terminalItems[5].click?.({} as never, undefined as never, {} as never)
    terminalItems[6].click?.({} as never, undefined as never, {} as never)
    terminalItems[8].click?.({} as never, undefined as never, {} as never)
    expect(onNewTerminal).toHaveBeenCalledOnce()
    expect(onCloseActiveTerminal).toHaveBeenCalledOnce()
    expect(onPreviousTerminal).toHaveBeenCalledOnce()
    expect(onNextTerminal).toHaveBeenCalledOnce()
    expect(onToggleTerminalMaximized).toHaveBeenCalledOnce()

    expect(displayItems[6].accelerator).toBe('CmdOrCtrl+P')
    displayItems[6].click?.({} as never, undefined as never, {} as never)
    expect(onTogglePreambleArea).toHaveBeenCalledOnce()
    expect(displayItems[7]).toMatchObject({
      label: 'Slides Mode',
      type: 'checkbox',
      checked: false,
      accelerator: 'CmdOrCtrl+F5'
    })
    displayItems[7].click?.({ checked: true } as never, undefined as never, {} as never)
    expect(onSetSlidesMode).toHaveBeenCalledWith(true)
    expect(displayItems[8].accelerator).toBe('F5')
    displayItems[8].click?.({} as never, undefined as never, {} as never)
    expect(onOpenPresenter).toHaveBeenCalledOnce()

    expect(displayItems[9]).toMatchObject({
      label: 'Smooth Caret Animation',
      type: 'checkbox',
      checked: true
    })
    displayItems[9].click?.(
      { checked: false } as never,
      undefined as never,
      {} as never
    )
    expect(onSetSmoothCaretAnimation).toHaveBeenCalledWith(false)

    const externalEditSubmenu = expectSubmenuItems(displayItems[10])
    expect(externalEditSubmenu).toMatchObject([
      { label: 'Adaptive Typing', type: 'radio', checked: true },
      { label: 'By Node', type: 'radio', checked: false },
      { label: 'Off', type: 'radio', checked: false }
    ])
    externalEditSubmenu[1].click?.(
      {} as never,
      undefined as never,
      {} as never
    )
    expect(onSetExternalEditAnimationMode).toHaveBeenCalledWith('nodes')

    const appearanceSubmenu = expectSubmenuItems(displayItems[12])
    appearanceSubmenu[2].click?.({} as never, undefined as never, {} as never)
    expect(onSetColorTheme).toHaveBeenCalledWith('dark')

    const languageSubmenu = expectSubmenuItems(displayItems[13])
    languageSubmenu[2].click?.({} as never, undefined as never, {} as never)
    expect(onSetLocale).toHaveBeenCalledWith('zh-CN')

    const blockControlsItem = displayItems[15]
    const blockControlsSubmenu = expectSubmenuItems(blockControlsItem)
    blockControlsSubmenu[2].click?.({} as never, undefined as never, {} as never)
    expect(onSetDocumentBlockControlMode).toHaveBeenCalledWith('hover')
    blockControlsSubmenu[0].click?.({} as never, undefined as never, {} as never)
    expect(onSetDocumentBlockControlMode).toHaveBeenCalledWith('off')

    const whitespaceItem = displayItems[16]
    const whitespaceSubmenu = expectSubmenuItems(whitespaceItem)
    whitespaceSubmenu[2].click?.({} as never, undefined as never, {} as never)
    expect(onSetWhitespaceHintDisplay).toHaveBeenCalledWith('color')
    expect(displayItems.some((item) => item.role === 'reload')).toBe(false)
    expect(displayItems.some((item) => item.role === 'toggleDevTools')).toBe(false)

    const editItems = expectSubmenuItems(menu.find((item) => item.label === '&Edit'))
    expect(editItems[1].accelerator).toBe('CmdOrCtrl+Y')
    editItems[0].click?.({} as never, undefined as never, {} as never)
    editItems[1].click?.({} as never, undefined as never, {} as never)
    expect(editItems[0]).not.toHaveProperty('role')
    expect(editItems[1]).not.toHaveProperty('role')
    expect(onUndo).toHaveBeenCalledOnce()
    expect(onRedo).toHaveBeenCalledOnce()
    const selectAllItem = editItems.find((item) => item.label === 'Select All')
    expect(selectAllItem).toMatchObject({ accelerator: 'CmdOrCtrl+A' })
    selectAllItem?.click?.({} as never, undefined as never, {} as never)
    expect(onSelectAll).toHaveBeenCalledOnce()
    editItems.find((item) => item.label === 'Find…')
      ?.click?.({} as never, undefined as never, {} as never)
    editItems.find((item) => item.label === 'Find Next')
      ?.click?.({} as never, undefined as never, {} as never)
    editItems.find((item) => item.label === 'Find Previous')
      ?.click?.({} as never, undefined as never, {} as never)
    expect(onFind).toHaveBeenCalledOnce()
    expect(onFindNext).toHaveBeenCalledOnce()
    expect(onFindPrevious).toHaveBeenCalledOnce()
    const documentEnterItems = expectSubmenuItems(
      editItems.find((item) => item.label === 'Enter Key in Document')
    )
    expect(documentEnterItems.map((item) => item.checked)).toEqual([true, false])
    documentEnterItems[1].click?.({} as never, undefined as never, {} as never)
    expect(onSetDocumentEnterBehavior).toHaveBeenCalledWith('line-break')
    expect(editItems.find((item) => item.label === 'Version History…')).toBeUndefined()
    const pasteAsPlainText = editItems.find((item) => item.label === 'Paste as Plain Text')
    expect(pasteAsPlainText).toMatchObject({
      label: 'Paste as Plain Text',
      accelerator: 'CmdOrCtrl+Shift+V'
    })
    pasteAsPlainText?.click?.({} as never, undefined as never, {} as never)
    editItems.find((item) => item.label === 'Paste Rich Text as Typst')
      ?.click?.({} as never, undefined as never, {} as never)
    editItems.find((item) => item.label === 'Paste Markdown as Typst')
      ?.click?.({} as never, undefined as never, {} as never)
    expect(onPaste.mock.calls).toEqual([
      ['plain-text'],
      ['rich-text'],
      ['markdown']
    ])
    expect(editItems.find((item) => item.label === 'Format Document')).toBeUndefined()

    const formatItems = expectSubmenuItems(menu.find((item) => item.label === 'F&ormat'))
    expect(formatItems.map((item) => item.label ?? item.type)).toEqual([
      'Strong Emphasis',
      'Emphasis',
      'Underline',
      'Raw Text',
      'separator',
      'Highlight',
      'Strikethrough',
      'separator',
      'Superscript',
      'Subscript',
      'separator',
      'Increase Heading Level',
      'Decrease Heading Level',
      'separator',
      'Format Document',
      'separator',
      'Document Setup…'
    ])
    expect(formatItems.slice(0, 4).map((item) => item.accelerator)).toEqual([
      'CmdOrCtrl+B',
      'CmdOrCtrl+I',
      'CmdOrCtrl+U',
      'CmdOrCtrl+R'
    ])
    expect(formatItems.filter((item) => item.type !== 'separator').map((item) => (
      [item.label, item.accelerator]
    ))).toEqual([
      ['Strong Emphasis', 'CmdOrCtrl+B'],
      ['Emphasis', 'CmdOrCtrl+I'],
      ['Underline', 'CmdOrCtrl+U'],
      ['Raw Text', 'CmdOrCtrl+R'],
      ['Highlight', 'CmdOrCtrl+H'],
      ['Strikethrough', 'CmdOrCtrl+Shift+U'],
      ['Superscript', 'CmdOrCtrl+Shift+='],
      ['Subscript', 'CmdOrCtrl+Shift+-'],
      ['Increase Heading Level', 'CmdOrCtrl+Shift+]'],
      ['Decrease Heading Level', 'CmdOrCtrl+Shift+['],
      ['Format Document', 'Shift+Alt+F'],
      ['Document Setup…', undefined]
    ])
    formatItems.at(-1)?.click?.({} as never, undefined as never, {} as never)
    expect(onOpenDocumentSetup).toHaveBeenCalledOnce()
    for (const item of formatItems.filter((item) =>
      item.type !== 'separator' &&
      item.label !== 'Format Document' &&
      item.label !== 'Document Setup…'
    )) {
      item.click?.({} as never, undefined as never, {} as never)
    }
    expect(onFormat.mock.calls).toEqual([
      ['toggleStrong'],
      ['toggleEmphasis'],
      ['toggleUnderline'],
      ['toggleRaw'],
      ['toggleHighlight'],
      ['toggleStrikethrough'],
      ['toggleSuperscript'],
      ['toggleSubscript'],
      ['increaseHeading'],
      ['decreaseHeading']
    ])
    const formatDocumentItem = formatItems.find((item) => item.label === 'Format Document')
    expect(formatDocumentItem?.accelerator).toBe('Shift+Alt+F')
    formatDocumentItem?.click?.({} as never, undefined as never, {} as never)
    expect(onFormatDocument).toHaveBeenCalledOnce()

    const helpItems = expectSubmenuItems(menu.find((item) => item.label === '&Help'))
    expect(helpItems.map((item) => item.label ?? item.type)).toEqual([
      'What\'s New…',
      'Quick Start',
      'Typst Reference',
      'Workspaces and Files',
      'Images and Resources',
      'Visual Tools',
      'More Topics…',
      'separator',
      'Credits',
      'Change Log',
      'Privacy Policy',
      'separator',
      'Website',
      'Feedback',
      'separator',
      'About Tylina'
    ])
    helpItems[1].click?.({} as never, undefined as never, {} as never)
    helpItems.find((item) => item.label === 'Credits')
      ?.click?.({} as never, undefined as never, {} as never)
    helpItems.find((item) => item.label === 'Website')
      ?.click?.({} as never, undefined as never, {} as never)
    helpItems.find((item) => item.label === 'Feedback')
      ?.click?.({} as never, undefined as never, {} as never)
    helpItems.at(-1)?.click?.({} as never, undefined as never, {} as never)
    expect(onOpenHelpDocument.mock.calls).toEqual([
      ['quick-start'],
      ['credits']
    ])
    expect(onOpenWebsite).toHaveBeenCalledOnce()
    expect(onOpenFeedback).toHaveBeenCalledOnce()
    expect(onOpenAbout).toHaveBeenCalledOnce()
  })
})

function expectSubmenuItems(
  item: MenuItemConstructorOptions | undefined
): MenuItemConstructorOptions[] {
  expect(Array.isArray(item?.submenu)).toBe(true)
  return item?.submenu as MenuItemConstructorOptions[]
}
