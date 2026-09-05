import type { FormatCommand } from './editor-commands'
import type { TranslationKey } from './locale'

/** Shared command identity, order and shortcuts for the native and Web menus. */
export const FORMAT_MENU_GROUPS = [
  [
    { key: 'menu.strongEmphasis', command: 'toggleStrong', accelerator: 'CmdOrCtrl+B' },
    { key: 'menu.emphasis', command: 'toggleEmphasis', accelerator: 'CmdOrCtrl+I' },
    { key: 'menu.underline', command: 'toggleUnderline', accelerator: 'CmdOrCtrl+U' },
    { key: 'menu.rawText', command: 'toggleRaw', accelerator: 'CmdOrCtrl+R' }
  ],
  [
    { key: 'menu.highlight', command: 'toggleHighlight', accelerator: 'CmdOrCtrl+H' },
    { key: 'menu.strikethrough', command: 'toggleStrikethrough', accelerator: 'CmdOrCtrl+Shift+U' }
  ],
  [
    { key: 'menu.superscript', command: 'toggleSuperscript', accelerator: 'CmdOrCtrl+Shift+=' },
    { key: 'menu.subscript', command: 'toggleSubscript', accelerator: 'CmdOrCtrl+Shift+-' }
  ],
  [
    { key: 'menu.increaseHeading', command: 'increaseHeading', accelerator: 'CmdOrCtrl+Shift+]' },
    { key: 'menu.decreaseHeading', command: 'decreaseHeading', accelerator: 'CmdOrCtrl+Shift+[' }
  ]
] as const satisfies readonly (readonly { key: TranslationKey; command: FormatCommand; accelerator: string }[])[]
