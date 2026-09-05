import type { MenuItemConstructorOptions } from 'electron'

import {
  createColorThemeSubmenu,
  createDocumentBlockControlModeSubmenu,
  createDocumentEnterBehaviorSubmenu,
  createExternalEditAnimationModeSubmenu,
  createLocaleSubmenu,
  createMathConversionSubmenu,
  createWhitespaceHintDisplaySubmenu
} from '../editor/settings-menu'
import { createTemplateGallerySubmenu } from '../template-gallery/menu'
import type {
  ColorThemePreference,
  DocumentBlockControlMode,
  DocumentEnterBehavior,
  ExternalEditAnimationMode,
  MathConversionPreference,
  WhitespaceHintDisplay
} from '@tylina/editor-host/editor-settings'
import type { TemplateGalleryState, TemplateRecentEntry } from '@tylina/editor-host/template-gallery'
import { translate, type AppLocale, type LocalePreference } from '@tylina/editor-host/locale'
import type {
  FormatCommand,
  InsertMarkupCommand
} from '@tylina/editor-host/editor-commands'
import {
  DISPLAY_MENU_ITEM_IDS,
  type ApplicationMenuDisplayState,
  type ApplicationMenuFileState
} from '@tylina/editor-host/application-menu'
import type { PersistedRecentEntry } from '@tylina/editor-host/workspace-persistence'
import type { ClipboardPasteMode } from '@tylina/editor-host/clipboard'
import {
  HELP_GUIDE_DOCUMENTS,
  HELP_PRODUCT_DOCUMENTS,
  type HelpDocumentId
} from '@tylina/editor-host/help-documents'

export function createApplicationMenuTemplate({
  appName,
  platform,
  templateState,
  whitespaceHintDisplay,
  documentBlockControlMode,
  documentEnterBehavior,
  smoothCaretAnimationEnabled,
  externalEditAnimationMode,
  colorTheme,
  mathConversion,
  locale,
  localePreference,
  displayState,
  fileState,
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
  onOpenFonts,
  onOpenAgent,
  onOpenStatistics,
  onOpenProfiling,
  onQuickExportPdf,
  onOpenExportTool,
  onOpenImportTool,
  onNewDraft,
  onOpenWorkspaceItem,
  onOpenRecentEntry,
  onSaveWorkspace,
  onSaveWorkspaceAs,
  onTogglePreambleArea,
  onSetSplitView,
  onSetSlidesMode,
  onSetSidebarVisible,
  onShowNodes,
  onSetAgentVisible,
  onSetTerminalVisible,
  onOpenPresenter,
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
}: {
  appName: string
  platform: NodeJS.Platform
  templateState: TemplateGalleryState | null
  whitespaceHintDisplay: WhitespaceHintDisplay
  documentBlockControlMode: DocumentBlockControlMode
  documentEnterBehavior: DocumentEnterBehavior
  smoothCaretAnimationEnabled: boolean
  externalEditAnimationMode: ExternalEditAnimationMode
  colorTheme: ColorThemePreference
  mathConversion: MathConversionPreference
  locale: AppLocale
  localePreference: LocalePreference
  displayState: ApplicationMenuDisplayState
  fileState: ApplicationMenuFileState
  onSetWhitespaceHintDisplay: (display: WhitespaceHintDisplay) => void
  onSetDocumentBlockControlMode: (mode: DocumentBlockControlMode) => void
  onSetDocumentEnterBehavior: (behavior: DocumentEnterBehavior) => void
  onSetSmoothCaretAnimation: (enabled: boolean) => void
  onSetExternalEditAnimationMode: (mode: ExternalEditAnimationMode) => void
  onSetColorTheme: (theme: ColorThemePreference) => void
  onSetMathConversion: (mode: MathConversionPreference) => void
  onSetLocale: (locale: LocalePreference) => void
  onOpenSettings: () => void
  onOpenTemplateGallery: () => void
  onOpenTemplate: (template: TemplateRecentEntry) => void
  onOpenQuiver: () => void
  onOpenMathEditor: () => void
  onOpenTableEditor: () => void
  onOpenMermaidEditor: () => void
  onOpenQuickInsert: () => void
  onOpenDocumentReuse: () => void
  onOpenPackagePrefix: () => void
  onOpenTheoremInsertion: () => void
  onOpenDocumentSetup: () => void
  onInsertContent: (command: InsertMarkupCommand) => void
  onPasteClipboardImage: () => void
  onInsertLocalImage: () => void
  onOpenSymbolPalette: () => void
  onOpenFonts: () => void
  onOpenAgent: () => void
  onOpenStatistics: () => void
  onOpenProfiling: () => void
  onQuickExportPdf: () => void
  onOpenExportTool: () => void
  onOpenImportTool: () => void
  onNewDraft: () => void
  onOpenWorkspaceItem: (kind: 'file' | 'workspace') => void
  onOpenRecentEntry: (entry: PersistedRecentEntry) => void
  onSaveWorkspace: () => void
  onSaveWorkspaceAs: () => void
  onTogglePreambleArea: () => void
  onSetSplitView: (visible: boolean) => void
  onSetSlidesMode: (visible: boolean) => void
  onSetSidebarVisible: (visible: boolean) => void
  onShowNodes: () => void
  onSetAgentVisible: (visible: boolean) => void
  onSetTerminalVisible: (visible: boolean) => void
  onOpenPresenter: () => void
  onUndo: () => void
  onRedo: () => void
  onSelectAll: () => void
  onFind: () => void
  onFindNext: () => void
  onFindPrevious: () => void
  onPaste: (mode: Exclude<ClipboardPasteMode, 'smart'>) => void
  onFormat: (command: FormatCommand) => void
  onFormatDocument: () => void
  onOpenHistory: () => void
  onToggleTerminalMaximized: () => void
  onNewTerminal: () => void
  onCloseActiveTerminal: () => void
  onNextTerminal: () => void
  onPreviousTerminal: () => void
  onOpenHelpDocument: (documentId: HelpDocumentId) => void
  onOpenWebsite: () => void
  onOpenFeedback: () => void
  onOpenAbout: () => void
}): MenuItemConstructorOptions[] {
  const templatesSubmenu = createTemplateGallerySubmenu({
    favoriteTemplates: templateState?.favoriteTemplates ?? [],
    recentTemplates: templateState?.recentTemplates ?? [],
    locale,
    onOpenGallery: onOpenTemplateGallery,
    onOpenTemplate
  })
  const terminalSubmenu: MenuItemConstructorOptions[] = [
    {
      id: DISPLAY_MENU_ITEM_IDS.terminal,
      label: translate(locale, 'menu.showTerminal'),
      type: 'checkbox',
      checked: displayState.terminalVisible,
      accelerator: 'Control+`',
      click: (item) => onSetTerminalVisible(item.checked)
    },
    { type: 'separator' },
    {
      label: translate(locale, 'menu.newTerminal'),
      accelerator: 'Control+Shift+`',
      click: onNewTerminal
    },
    {
      label: translate(locale, 'menu.closeTerminal'),
      click: onCloseActiveTerminal
    },
    { type: 'separator' },
    {
      label: translate(locale, 'menu.previousTerminal'),
      click: onPreviousTerminal
    },
    {
      label: translate(locale, 'menu.nextTerminal'),
      click: onNextTerminal
    },
    { type: 'separator' },
    {
      label: translate(locale, 'menu.toggleTerminalMaximized'),
      accelerator: 'Control+Shift+Q',
      click: onToggleTerminalMaximized
    }
  ]

  return [
    ...(platform === 'darwin'
      ? [
          {
            label: appName,
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              {
                label: translate(locale, 'menu.settings'),
                accelerator: 'CmdOrCtrl+,',
                click: onOpenSettings
              },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' }
            ]
          } satisfies MenuItemConstructorOptions
        ]
      : []),
    {
      label: createApplicationMenuTopLevelLabel(
        translate(locale, 'menu.file'), 'F', platform
      ),
      submenu: [
        {
          label: translate(locale, 'menu.newDraft'),
          accelerator: 'CmdOrCtrl+N',
          click: onNewDraft
        },
        { type: 'separator' },
        {
          label: translate(locale, 'menu.openFile'),
          accelerator: 'CmdOrCtrl+O',
          click: () => onOpenWorkspaceItem('file')
        },
        {
          label: translate(locale, 'menu.openFolder'),
          click: () => onOpenWorkspaceItem('workspace')
        },
        {
          label: translate(locale, 'menu.openRecent'),
          submenu: createOpenRecentSubmenu({
            entries: fileState.recentEntries,
            locale,
            onOpen: onOpenRecentEntry
          })
        },
        { type: 'separator' },
        {
          label: translate(locale, 'menu.save'),
          accelerator: 'CmdOrCtrl+S',
          enabled: fileState.canSave,
          click: onSaveWorkspace
        },
        {
          label: translate(locale, 'menu.saveAs'),
          accelerator: 'CmdOrCtrl+Shift+S',
          enabled: fileState.canSave,
          click: onSaveWorkspaceAs
        },
        {
          label: translate(locale, 'menu.history'),
          enabled: fileState.canShowHistory,
          click: onOpenHistory
        },
        { type: 'separator' },
        {
          label: translate(locale, 'menu.importTool'),
          click: onOpenImportTool
        },
        { type: 'separator' },
        {
          label: translate(locale, 'menu.export'),
          submenu: [
            {
              label: translate(locale, 'menu.exportPdf'),
              accelerator: 'CmdOrCtrl+Shift+E',
              click: onQuickExportPdf
            },
            { type: 'separator' },
            {
              label: translate(locale, 'menu.exportTool'),
              click: onOpenExportTool
            }
          ]
        },
        { type: 'separator' },
        ...(platform === 'darwin'
          ? []
          : [{
              label: translate(locale, 'menu.settings'),
              accelerator: 'CmdOrCtrl+,',
              click: onOpenSettings
            }, { type: 'separator' }] satisfies MenuItemConstructorOptions[]),
        { role: platform === 'darwin' ? 'close' : 'quit' }
      ]
    },
    {
      label: createApplicationMenuTopLevelLabel(
        translate(locale, 'menu.edit'), 'E', platform
      ),
      submenu: [
        {
          label: translate(locale, 'menu.undo'),
          accelerator: 'CmdOrCtrl+Z',
          click: onUndo
        },
        {
          label: translate(locale, 'menu.redo'),
          accelerator: platform === 'darwin' ? 'CmdOrCtrl+Shift+Z' : 'CmdOrCtrl+Y',
          click: onRedo
        },
        { type: 'separator' },
        {
          label: translate(locale, 'menu.find'),
          accelerator: 'CmdOrCtrl+F',
          click: onFind
        },
        {
          label: translate(locale, 'menu.findNext'),
          accelerator: 'CmdOrCtrl+G',
          click: onFindNext
        },
        {
          label: translate(locale, 'menu.findPrevious'),
          accelerator: 'CmdOrCtrl+Shift+G',
          click: onFindPrevious
        },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        {
          label: translate(locale, 'menu.pasteAsPlainText'),
          accelerator: 'CmdOrCtrl+Shift+V',
          click: () => onPaste('plain-text')
        },
        {
          label: translate(locale, 'menu.pasteRichTextAsTypst'),
          click: () => onPaste('rich-text')
        },
        {
          label: translate(locale, 'menu.pasteMarkdownAsTypst'),
          click: () => onPaste('markdown')
        },
        { type: 'separator' },
        {
          label: translate(locale, 'menu.selectAll'),
          accelerator: 'CmdOrCtrl+A',
          click: onSelectAll
        },
        { type: 'separator' },
        {
          label: translate(locale, 'menu.documentEnterBehavior'),
          submenu: createDocumentEnterBehaviorSubmenu({
            selectedBehavior: documentEnterBehavior,
            onSetBehavior: onSetDocumentEnterBehavior,
            locale
          })
        }
      ]
    },
    {
      label: createApplicationMenuTopLevelLabel(
        translate(locale, 'menu.format'), 'O', platform
      ),
      submenu: createFormatSubmenu({
        locale,
        onFormat,
        onFormatDocument,
        onOpenDocumentSetup
      })
    },
    {
      label: createApplicationMenuTopLevelLabel(
        translate(locale, 'menu.insert'), 'I', platform
      ),
      submenu: createInsertSubmenu({
        locale,
        onOpenQuickInsert,
        onOpenDocumentReuse,
        onOpenPackagePrefix,
        onOpenTheoremInsertion,
        onInsertContent,
        onPasteClipboardImage,
        onInsertLocalImage,
        onOpenSymbolPalette,
        onOpenQuiver,
        onOpenMathEditor,
        onOpenTableEditor,
        onOpenMermaidEditor,
        mathConversion,
        onSetMathConversion
      })
    },
    {
      label: createApplicationMenuTopLevelLabel(
        translate(locale, 'menu.templates'), 'M', platform
      ),
      submenu: templatesSubmenu
    },
    {
      label: createApplicationMenuTopLevelLabel(
        translate(locale, 'menu.tools'), 'T', platform
      ),
      submenu: [
        {
          label: translate(locale, 'menu.agentTask'),
          accelerator: 'CmdOrCtrl+Shift+A',
          click: onOpenAgent
        },
        { type: 'separator' },
        {
          label: translate(locale, 'menu.fonts'),
          click: onOpenFonts
        },
        { type: 'separator' },
        {
          label: translate(locale, 'menu.statistics'),
          click: onOpenStatistics
        },
        {
          label: translate(locale, 'menu.profiling'),
          click: onOpenProfiling
        }
      ]
    },
    {
      label: createApplicationMenuTopLevelLabel(
        translate(locale, 'menu.display'), 'D', platform
      ),
      submenu: [
        {
          id: DISPLAY_MENU_ITEM_IDS.splitView,
          label: translate(locale, 'menu.splitView'),
          type: 'checkbox',
          checked: displayState.splitView,
          click: (item) => onSetSplitView(item.checked)
        },
        {
          id: DISPLAY_MENU_ITEM_IDS.sidebar,
          label: translate(locale, 'menu.sidebar'),
          type: 'checkbox',
          checked: displayState.sidebarVisible,
          click: (item) => onSetSidebarVisible(item.checked)
        },
        {
          label: translate(locale, 'menu.nodes'),
          accelerator: 'CmdOrCtrl+Shift+N',
          click: onShowNodes
        },
        {
          id: DISPLAY_MENU_ITEM_IDS.agent,
          label: translate(locale, 'menu.agent'),
          type: 'checkbox',
          checked: displayState.agentVisible,
          click: (item) => onSetAgentVisible(item.checked)
        },
        {
          label: translate(locale, 'menu.terminal'),
          submenu: terminalSubmenu
        },
        { type: 'separator' },
        {
          label: translate(locale, 'menu.preambleArea'),
          accelerator: 'CmdOrCtrl+P',
          click: onTogglePreambleArea
        },
        {
          id: DISPLAY_MENU_ITEM_IDS.slidesMode,
          label: translate(locale, 'menu.slidesMode'),
          type: 'checkbox',
          checked: displayState.slidesMode,
          accelerator: 'CmdOrCtrl+F5',
          click: (item) => onSetSlidesMode(item.checked)
        },
        {
          label: translate(locale, 'menu.presenterMode'),
          accelerator: 'F5',
          click: onOpenPresenter
        },
        {
          label: translate(locale, 'menu.smoothCaretAnimation'),
          type: 'checkbox',
          checked: smoothCaretAnimationEnabled,
          click: (item) => onSetSmoothCaretAnimation(item.checked)
        },
        {
          label: translate(locale, 'menu.externalEditAnimation'),
          submenu: createExternalEditAnimationModeSubmenu({
            selectedMode: externalEditAnimationMode,
            onSetMode: onSetExternalEditAnimationMode,
            locale
          })
        },
        { type: 'separator' },
        {
          label: translate(locale, 'menu.appearance'),
          submenu: createColorThemeSubmenu({
            selectedTheme: colorTheme,
            onSetTheme: onSetColorTheme,
            locale
          })
        },
        {
          label: translate(locale, 'menu.language'),
          submenu: createLocaleSubmenu({ selectedLocale: localePreference, onSetLocale, locale })
        },
        { type: 'separator' },
        {
          label: translate(locale, 'menu.blockControls'),
          submenu: createDocumentBlockControlModeSubmenu({
            selectedMode: documentBlockControlMode,
            onSetMode: onSetDocumentBlockControlMode,
            locale
          })
        },
        {
          label: translate(locale, 'menu.whitespace'),
          submenu: createWhitespaceHintDisplaySubmenu({
            selectedDisplay: whitespaceHintDisplay,
            onSetDisplay: onSetWhitespaceHintDisplay,
            locale
          })
        },
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    },
    {
      label: createApplicationMenuTopLevelLabel(
        translate(locale, 'menu.window'), 'W', platform
      ),
      submenu: [{ role: 'minimize' }, { role: 'zoom' }]
    },
    {
      label: createApplicationMenuTopLevelLabel(
        translate(locale, 'menu.help'), 'H', platform
      ),
      submenu: [
        ...HELP_GUIDE_DOCUMENTS.map((document) => ({
          label: translate(locale, document.menuLabelKey),
          click: () => onOpenHelpDocument(document.id)
        })),
        { type: 'separator' as const },
        ...HELP_PRODUCT_DOCUMENTS.map((document) => ({
          label: translate(locale, document.menuLabelKey),
          click: () => onOpenHelpDocument(document.id)
        })),
        { type: 'separator' as const },
        {
          label: translate(locale, 'help.website'),
          click: onOpenWebsite
        },
        {
          label: translate(locale, 'help.feedback'),
          click: onOpenFeedback
        },
        { type: 'separator' as const },
        {
          label: translate(locale, 'menu.about'),
          click: onOpenAbout
        }
      ]
    }
  ]
}

export function createApplicationMenuTopLevelLabel(
  label: string,
  mnemonic: string,
  platform: NodeJS.Platform
): string {
  if (platform !== 'win32' && platform !== 'linux') {
    return label
  }
  const index = label.toLowerCase().indexOf(mnemonic.toLowerCase())
  if (index < 0) {
    return `${label}(&${mnemonic.toUpperCase()})`
  }
  return `${label.slice(0, index)}&${label.slice(index)}`
}

function createOpenRecentSubmenu({
  entries,
  locale,
  onOpen
}: {
  entries: PersistedRecentEntry[]
  locale: AppLocale
  onOpen: (entry: PersistedRecentEntry) => void
}): MenuItemConstructorOptions[] {
  const recentEntries = [...entries]
    .sort((left, right) => right.updatedAt - left.updatedAt)
    .slice(0, 10)
  if (recentEntries.length === 0) {
    return [{ label: translate(locale, 'menu.noRecent'), enabled: false }]
  }
  return recentEntries.map((entry) => ({
    label: entry.label,
    sublabel: entry.kind === 'file' ? entry.rootPath : undefined,
    click: () => onOpen(entry)
  }))
}

function createInsertSubmenu({
  locale,
  onOpenQuickInsert,
  onOpenDocumentReuse,
  onOpenPackagePrefix,
  onOpenTheoremInsertion,
  onInsertContent,
  onPasteClipboardImage,
  onInsertLocalImage,
  onOpenSymbolPalette,
  onOpenQuiver,
  onOpenMathEditor,
  onOpenTableEditor,
  onOpenMermaidEditor,
  mathConversion,
  onSetMathConversion
}: {
  locale: AppLocale
  onOpenQuickInsert: () => void
  onOpenDocumentReuse: () => void
  onOpenPackagePrefix: () => void
  onOpenTheoremInsertion: () => void
  onInsertContent: (command: InsertMarkupCommand) => void
  onPasteClipboardImage: () => void
  onInsertLocalImage: () => void
  onOpenSymbolPalette: () => void
  onOpenQuiver: () => void
  onOpenMathEditor: () => void
  onOpenTableEditor: () => void
  onOpenMermaidEditor: () => void
  mathConversion: MathConversionPreference
  onSetMathConversion: (mode: MathConversionPreference) => void
}): MenuItemConstructorOptions[] {
  const insert = (
    key: Parameters<typeof translate>[1],
    command: InsertMarkupCommand
  ): MenuItemConstructorOptions => ({
    label: translate(locale, key),
    click: () => onInsertContent(command)
  })

  return [
    {
      label: translate(locale, 'menu.quickInsert'),
      accelerator: 'CmdOrCtrl+Shift+I',
      click: onOpenQuickInsert
    },
    {
      label: translate(locale, 'menu.documentReuse'),
      click: onOpenDocumentReuse
    },
    {
      label: translate(locale, 'menu.packagePrefix'),
      click: onOpenPackagePrefix
    },
    { type: 'separator' },
    {
      label: translate(locale, 'menu.heading'),
      submenu: ([1, 2, 3, 4, 5, 6] as const).map((level) => ({
        label: translate(locale, 'menu.headingLevel', { level }),
        click: () => onInsertContent(`heading-${level}`)
      }))
    },
    insert('menu.bulletList', 'bullet-list'),
    insert('menu.numberedList', 'numbered-list'),
    insert('menu.termList', 'term-list'),
    { type: 'separator' },
    insert('menu.paragraphBreak', 'paragraph-break'),
    insert('menu.lineBreak', 'line-break'),
    insert('menu.pageBreak', 'page-break'),
    {
      label: translate(locale, 'menu.math'),
      submenu: [
        insert('menu.inlineMath', 'inline-math'),
        insert('menu.blockMath', 'block-math'),
        { type: 'separator' },
        {
          label: translate(locale, 'menu.visualFormula'),
          click: onOpenMathEditor
        }
      ]
    },
    {
      label: translate(locale, 'menu.mathConversion'),
      submenu: createMathConversionSubmenu({
        selectedMode: mathConversion,
        onSetMode: onSetMathConversion,
        locale
      })
    },
    { type: 'separator' },
    insert('menu.link', 'link'),
    insert('menu.label', 'label'),
    insert('menu.reference', 'reference'),
    {
      label: translate(locale, 'menu.image'),
      submenu: [
        {
          label: translate(locale, 'menu.pasteClipboardImage'),
          click: onPasteClipboardImage
        },
        {
          label: translate(locale, 'menu.insertLocalImage'),
          click: onInsertLocalImage
        }
      ]
    },
    { type: 'separator' },
    {
      label: translate(locale, 'menu.table'),
      submenu: [
        insert('menu.basicTable', 'table'),
        {
          label: translate(locale, 'menu.visualTable'),
          click: onOpenTableEditor
        }
      ]
    },
    insert('menu.quote', 'quote'),
    insert('menu.footnote', 'footnote'),
    {
      label: translate(locale, 'menu.theoremBlock'),
      click: onOpenTheoremInsertion
    },
    insert('menu.outline', 'outline'),
    { type: 'separator' },
    {
      label: translate(locale, 'menu.symbols'),
      accelerator: 'CmdOrCtrl+Shift+P',
      click: onOpenSymbolPalette
    },
    {
      label: translate(locale, 'menu.commutativeDiagram'),
      click: onOpenQuiver
    },
    {
      label: translate(locale, 'menu.mermaidDiagram'),
      click: onOpenMermaidEditor
    }
  ]
}

function createFormatSubmenu({
  locale,
  onFormat,
  onFormatDocument,
  onOpenDocumentSetup
}: {
  locale: AppLocale
  onFormat: (command: FormatCommand) => void
  onFormatDocument: () => void
  onOpenDocumentSetup: () => void
}): MenuItemConstructorOptions[] {
  const format = (
    key: Parameters<typeof translate>[1],
    command: FormatCommand,
    accelerator?: string
  ): MenuItemConstructorOptions => ({
    label: translate(locale, key),
    ...(accelerator ? { accelerator } : {}),
    click: () => onFormat(command)
  })

  return [
    format('menu.strongEmphasis', 'toggleStrong', 'CmdOrCtrl+B'),
    format('menu.emphasis', 'toggleEmphasis', 'CmdOrCtrl+I'),
    format('menu.underline', 'toggleUnderline', 'CmdOrCtrl+U'),
    format('menu.rawText', 'toggleRaw', 'CmdOrCtrl+R'),
    { type: 'separator' },
    format('menu.highlight', 'toggleHighlight', 'CmdOrCtrl+H'),
    format('menu.strikethrough', 'toggleStrikethrough', 'CmdOrCtrl+Shift+U'),
    { type: 'separator' },
    format('menu.superscript', 'toggleSuperscript', 'CmdOrCtrl+Shift+='),
    format('menu.subscript', 'toggleSubscript', 'CmdOrCtrl+Shift+-'),
    { type: 'separator' },
    format('menu.increaseHeading', 'increaseHeading', 'CmdOrCtrl+Shift+]'),
    format('menu.decreaseHeading', 'decreaseHeading', 'CmdOrCtrl+Shift+['),
    { type: 'separator' },
    {
      label: translate(locale, 'menu.formatDocument'),
      accelerator: 'Shift+Alt+F',
      click: onFormatDocument
    },
    { type: 'separator' },
    {
      label: translate(locale, 'menu.documentSetup'),
      click: onOpenDocumentSetup
    }
  ]
}
