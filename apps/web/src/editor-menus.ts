import type { createBrowserHost } from '@tylina/browser-host'
import { translate, type TranslationKey } from '@tylina/editor-host/locale'
import { FORMAT_MENU_GROUPS } from '@tylina/editor-host/format-menu'
import type { InsertMarkupCommand } from '@tylina/editor-host/editor-commands'
import type { MenuItem } from './menu'
import { createPreferenceMenus } from './preference-menus'
import { createElement } from 'react'
import IconSparkles from '@tabler/icons-react/dist/esm/icons/IconSparkles.mjs'
import IconColumns2 from '@tabler/icons-react/dist/esm/icons/IconColumns2.mjs'
import IconPresentation from '@tabler/icons-react/dist/esm/icons/IconPresentation.mjs'
import IconPlayerPlay from '@tabler/icons-react/dist/esm/icons/IconPlayerPlay.mjs'

type Browser = Awaited<ReturnType<typeof createBrowserHost>>

export function createEditorMenus(browser: Browser, onError: (error: unknown) => void) {
  const locale = document.documentElement.lang.startsWith('zh') ? 'zh-CN' : 'en'
  const t = (key: TranslationKey) => translate(locale, key)
  const { editor, menus, tools } = browser
  const preferences = createPreferenceMenus(browser, locale)
  const ready = browser.lifecycle.isReady()
  const mod = navigator.platform.toLowerCase().includes('mac') ? '⌘' : 'Ctrl+'
  const action = (key: TranslationKey, callback: () => void, shortcut?: string): MenuItem =>
    ({ label: t(key), action: callback, focus: 'editor', disabled: !ready, shortcut })
  const insert = (key: TranslationKey, command: InsertMarkupCommand) => action(key, () => editor.commands.insertMarkup.emit(command))
  const edit = [
    [action('menu.undo', editor.commands.undo.emit, `${mod}Z`), action('menu.redo', editor.commands.redo.emit, `⇧${mod}Z`)],
    [action('menu.cut', () => editor.copy(true), `${mod}X`), action('menu.copy', () => editor.copy(), `${mod}C`),
      action('menu.paste', () => { void editor.paste() }, `${mod}V`)],
    [action('menu.pasteAsPlainText', () => { void editor.paste('plain-text') }),
      action('menu.pasteRichTextAsTypst', () => { void editor.paste('rich-text') }),
      action('menu.pasteMarkdownAsTypst', () => { void editor.paste('markdown') })],
    [action('menu.selectAll', editor.commands.selectAll.emit, `${mod}A`)],
    [action('menu.find', menus.commands.find.emit, `${mod}F`), action('menu.findNext', menus.commands.findNext.emit),
      action('menu.findPrevious', menus.commands.findPrevious.emit)],
    [preferences.enter]
  ]
  const format = [
    ...FORMAT_MENU_GROUPS.map((group) => group.map(({ key, command, accelerator }) =>
      action(key, () => editor.commands.format.emit(command), accelerator.replace('CmdOrCtrl+', mod).replace('Shift+', '⇧')))),
    [action('menu.formatDocument', editor.commands.formatDocument.emit, '⇧⌥F')],
    [action('menu.documentSetup', tools.commands.documentSetup.emit)]
  ]
  const insertion: MenuItem[][] = [
    [action('menu.quickInsert', tools.commands.quickInsert.emit), action('menu.documentReuse', tools.commands.documentReuse.emit),
      action('menu.packagePrefix', tools.commands.packagePrefix.emit)],
    [{ label: t('menu.heading'), groups: [[...[1, 2, 3, 4, 5, 6].map((level): MenuItem => ({
      label: translate(locale, 'menu.headingLevel', { level }), focus: 'editor', disabled: !ready,
      action: () => editor.commands.insertMarkup.emit(`heading-${level}` as InsertMarkupCommand)
    }))]] }, insert('menu.bulletList', 'bullet-list'), insert('menu.numberedList', 'numbered-list'), insert('menu.termList', 'term-list')],
    [insert('menu.paragraphBreak', 'paragraph-break'), insert('menu.lineBreak', 'line-break'), insert('menu.pageBreak', 'page-break')],
    [{ label: t('menu.math'), groups: [[insert('menu.inlineMath', 'inline-math'), insert('menu.blockMath', 'block-math')],
      [action('menu.visualFormula', tools.commands.math.emit)]] },
      preferences.math],
    [insert('menu.link', 'link'), insert('menu.label', 'label'), insert('menu.reference', 'reference')],
    [{ label: t('menu.image'), groups: [[action('menu.pasteClipboardImage', () => { void editor.insertImage(true) }),
      action('menu.insertLocalImage', () => { void editor.insertImage() })]] },
    { label: t('menu.table'), groups: [[insert('menu.basicTable', 'table'), action('menu.visualTable', tools.commands.table.emit)]] }],
    [insert('menu.quote', 'quote'), insert('menu.footnote', 'footnote'), action('menu.theoremBlock', tools.commands.theorem.emit),
      insert('menu.outline', 'outline')],
    [action('menu.symbols', tools.commands.symbols.emit), action('menu.commutativeDiagram', tools.commands.quiver.emit),
      action('menu.mermaidDiagram', tools.commands.mermaid.emit)]
  ]
  const { displayState } = menus.getState()
  const icon = { size: 16, stroke: 1.65, 'aria-hidden': true as const }
  const split: MenuItem = { ...action('menu.splitView', () => menus.commands.setSplitView.emit(!displayState.splitView)),
    checked: displayState.splitView, icon: createElement(IconColumns2, icon) }
  const slides: MenuItem = { ...action('menu.slidesMode', () => menus.commands.setSlidesMode.emit(!displayState.slidesMode)),
    checked: displayState.slidesMode, icon: createElement(IconPresentation, icon) }
  const presenter: MenuItem = { ...action('menu.presenterMode', browser.presenter.show, 'F5'), focus: undefined,
    icon: createElement(IconPlayerPlay, icon) }
  const view: MenuItem[][] = [
    [split,
      { ...action('menu.sidebar', () => menus.commands.setSidebarVisible.emit(!displayState.sidebarVisible)), checked: displayState.sidebarVisible },
      action('menu.nodes', menus.commands.showNodes.emit)],
    [{ ...action('menu.agent', browser.showAgent, `⇧${mod}A`), focus: undefined,
      icon: createElement(IconSparkles, icon) }],
    [action('menu.preambleArea', editor.commands.togglePreambleArea.emit, `${mod}P`)],
    [slides, presenter],
    preferences.view,
    [{ label: locale === 'en' ? 'Full Screen' : '全屏', checked: Boolean(document.fullscreenElement), action: () => {
      void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(onError)
    } }]
  ]
  return { edit, format, insertion, view, quickView: [split, slides, presenter],
    editLabel: t('menu.edit'), formatLabel: t('menu.format'), viewLabel: t('menu.display') }
}
