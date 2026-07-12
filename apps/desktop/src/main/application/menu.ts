import type { MenuItemConstructorOptions } from 'electron'

import {
  createColorThemeSubmenu,
  createWhitespaceHintDisplaySubmenu
} from '../editor/settings-menu'
import { createTemplateGallerySubmenu } from '../template-gallery/menu'
import type {
  ColorThemePreference,
  WhitespaceHintDisplay
} from '../../shared/editor-settings'
import type { TemplateGalleryState, TemplateRecentEntry } from '../../shared/template-gallery'

export function createApplicationMenuTemplate({
  appName,
  platform,
  templateState,
  whitespaceHintDisplay,
  colorTheme,
  onSetWhitespaceHintDisplay,
  onSetColorTheme,
  onOpenTemplateGallery,
  onOpenTemplate,
  onOpenSymbolPalette,
  onOpenFonts,
  onOpenProfiling,
  onQuickExportPdf,
  onOpenExportTool,
  onUndo,
  onRedo
}: {
  appName: string
  platform: NodeJS.Platform
  templateState: TemplateGalleryState | null
  whitespaceHintDisplay: WhitespaceHintDisplay
  colorTheme: ColorThemePreference
  onSetWhitespaceHintDisplay: (display: WhitespaceHintDisplay) => void
  onSetColorTheme: (theme: ColorThemePreference) => void
  onOpenTemplateGallery: () => void
  onOpenTemplate: (template: TemplateRecentEntry) => void
  onOpenSymbolPalette: () => void
  onOpenFonts: () => void
  onOpenProfiling: () => void
  onQuickExportPdf: () => void
  onOpenExportTool: () => void
  onUndo: () => void
  onRedo: () => void
}): MenuItemConstructorOptions[] {
  const templatesSubmenu = createTemplateGallerySubmenu({
    favoriteTemplates: templateState?.favoriteTemplates ?? [],
    recentTemplates: templateState?.recentTemplates ?? [],
    onOpenGallery: onOpenTemplateGallery,
    onOpenTemplate
  })

  return [
    ...(platform === 'darwin'
      ? [
          {
            label: appName,
            submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'quit' }]
          } satisfies MenuItemConstructorOptions
        ]
      : []),
    {
      label: 'File',
      submenu: [{ role: platform === 'darwin' ? 'close' : 'quit' }]
    },
    {
      label: 'Edit',
      submenu: [
        {
          label: 'Undo',
          accelerator: 'CmdOrCtrl+Z',
          click: onUndo
        },
        {
          label: 'Redo',
          accelerator: platform === 'darwin' ? 'CmdOrCtrl+Shift+Z' : 'CmdOrCtrl+Y',
          click: onRedo
        },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' }
      ]
    },
    {
      label: 'Templates',
      submenu: templatesSubmenu
    },
    {
      label: 'Tools',
      submenu: [
        {
          label: 'Symbols…',
          click: onOpenSymbolPalette
        },
        {
          label: 'Fonts…',
          click: onOpenFonts
        },
        { type: 'separator' },
        {
          label: 'Profiling…',
          click: onOpenProfiling
        }
      ]
    },
    {
      label: 'Export',
      submenu: [
        {
          label: 'Export as PDF',
          accelerator: 'CmdOrCtrl+Shift+E',
          click: onQuickExportPdf
        },
        { type: 'separator' },
        {
          label: 'Export Tool…',
          click: onOpenExportTool
        }
      ]
    },
    {
      label: 'View',
      submenu: [
        {
          label: 'Appearance',
          submenu: createColorThemeSubmenu({
            selectedTheme: colorTheme,
            onSetTheme: onSetColorTheme
          })
        },
        { type: 'separator' },
        {
          label: 'Whitespace Hints',
          submenu: createWhitespaceHintDisplaySubmenu({
            selectedDisplay: whitespaceHintDisplay,
            onSetDisplay: onSetWhitespaceHintDisplay
          })
        },
        { type: 'separator' },
        { role: 'reload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    },
    {
      label: 'Window',
      submenu: [{ role: 'minimize' }, { role: 'zoom' }]
    }
  ]
}
