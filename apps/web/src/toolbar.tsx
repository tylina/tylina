import { useEffect, useReducer, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { IconSettings, IconLayoutSidebar, IconColumns2, IconFilePlus,
  IconFolderOpen, IconDownload, IconDeviceFloppy, IconCopy, IconTypography, IconChartBar,
  IconPresentation, IconHistory } from '@tabler/icons-react'
import { translateBrowser as t, type createBrowserHost } from '@tylina/browser-host'
import { createWorkspacePathBasename } from '@tylina/editor-host/workspace-path'
import { HELP_GUIDE_DOCUMENTS, HELP_PRODUCT_DOCUMENTS, HELP_EXTERNAL_URLS } from '@tylina/editor-host/help-documents'
import { translate } from '@tylina/editor-host/locale'
import { Menu, type MenuItem } from './menu'
import { createMenuFocus } from './menu-focus'
import { mountShortcuts } from './shortcuts'
import { createEditorMenus } from './editor-menus'
import manifest from '../package.json'

type Browser = Awaited<ReturnType<typeof createBrowserHost>>
type Props = { browser: Browser; onError(error: unknown): void }
const icon = { size: 16, stroke: 1.65, 'aria-hidden': true as const }

function Toolbar({ browser, onError, restoreEditor }: Props & { restoreEditor(): void }) {
  const { menus, tools, lifecycle, host } = browser
  const [, update] = useReducer((value: number) => value + 1, 0)
  useEffect(() => {
    const unsubscribers = [menus.subscribe(update), lifecycle.subscribe(update), browser.settings.subscribe(update), browser.templates.library.subscribe(update)]
    const observer = new MutationObserver(update)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] })
    document.addEventListener('fullscreenchange', update)
    return () => { unsubscribers.forEach((dispose) => dispose()); observer.disconnect(); document.removeEventListener('fullscreenchange', update) }
  }, [browser])
  const { displayState, fileState } = menus.getState()
  const ready = lifecycle.isReady()
  const identity = lifecycle.identity()
  const entry = fileState.recentEntries.find((entry) => entry.rootPath === identity?.rootPath)
  const title = entry?.label ?? (identity?.mainFilePath ? createWorkspacePathBasename(identity.mainFilePath) : 'Tylina')
  useEffect(() => { document.title = title === 'Tylina' ? title : `${title} — Tylina` }, [title])
  const action = (label: string, callback: () => void, image?: ReactNode, shortcut?: string): MenuItem =>
    ({ label, action: callback, icon: image, shortcut, disabled: !ready })
  const mod = navigator.platform.toLowerCase().includes('mac') ? '⌘' : 'Ctrl+'
  const file = [
    host.workspaceNavigation === false ? [] : [action(t('new'), () => menus.commands.newDraft.emit(), <IconFilePlus {...icon} />),
      action(t('open'), () => menus.commands.openWorkspaceItem.emit('file'), <IconFolderOpen {...icon} />, `${mod}O`),
      action(t('importFolder'), () => menus.commands.openWorkspaceItem.emit('workspace')),
      ...(browser.links ? [action(t('openUrl'), () => browser.links!.show('open'))] : [])],
    host.workspaceNavigation === false || !fileState.recentEntries.length ? [] : [{ label: t('recent'), groups: [
      fileState.recentEntries.map((entry) => action(entry.label, () => menus.commands.openRecentEntry.emit(entry)))
    ] }],
    [action(t('save'), () => { void lifecycle.save().catch(onError) }, <IconDeviceFloppy {...icon} />, `${mod}S`),
      ...(host.workspaceNavigation === false ? [] : [action(t('saveCopy'), () => menus.commands.saveWorkspaceAs.emit(), <IconCopy {...icon} />, `⇧${mod}S`)]),
      action(t('downloadZip'), () => { void browser.downloadWorkspace().catch(onError) }, <IconDownload {...icon} />)],
    ...(browser.git ? [[action('Git', () => { menus.commands.setSidebarVisible.emit(true); browser.git!.show() })]] : []),
    ...(browser.links ? [[action(t('workspaceLinks'), () => browser.links!.show('share'))]] : []),
    [{ ...action(t('history'), browser.history.show, <IconHistory {...icon} />), disabled: !fileState.canShowHistory }],
    [{ ...action(t('importContent'), browser.editor.commands.importContent.emit), focus: 'editor' as const }],
    [action(t('exportPdf'), browser.exports.quickPdf, <IconDownload {...icon} />),
      action(t('exportTool'), browser.exports.show)]
  ]
  const editing = createEditorMenus(browser, onError)
  const toolGroups = [
    [action('Agent', browser.agent.show, undefined, `⇧${mod}A`)],
    [action(t('fonts'), () => tools.commands.fonts.emit(), <IconTypography {...icon} />),
      action(t('statistics'), () => tools.commands.statistics.emit(), <IconChartBar {...icon} />)],
    [{ ...action(t('settings'), () => { void host.editorSettings?.showSettings() }, <IconSettings {...icon} />, `${mod},`), disabled: false }]
  ]
  const library = browser.templates.library.read()
  const templates = [
    [action(t('browseTemplates'), () => browser.templates.show(null))],
    library.favoriteTemplates.map((item) => action(item.name, () => browser.templates.show({ spec: item.spec }))),
    library.recentTemplates.filter((item) => !library.favoriteTemplateSpecs.includes(item.spec))
      .map((item) => action(item.name, () => browser.templates.show({ spec: item.spec })))
  ]
  const locale = document.documentElement.lang.startsWith('zh') ? 'zh-CN' : 'en'
  const help = [
    ...(browser.help ? [HELP_GUIDE_DOCUMENTS, HELP_PRODUCT_DOCUMENTS].map((documents) => documents.map((document) =>
      action(translate(locale, document.menuLabelKey), () => { void browser.help!.open(document.id, locale).catch(onError) }))) : []),
    [{ label: t('about'), action: () => tools.commands.about.emit({ version: manifest.version }) }],
    [{ label: t('website'), action: () => { window.open(HELP_EXTERNAL_URLS.website, '_blank', 'noopener,noreferrer') } },
      { label: translate(locale, 'help.feedback'), action: () => { window.open(HELP_EXTERNAL_URLS.feedback, '_blank', 'noopener,noreferrer') } }]
  ]
  const toolButton = (label: string, child: ReactNode, callback: () => void, pressed?: boolean, secondary = false) =>
    <button type="button" className={`web-icon-button${secondary ? ' web-secondary-control' : ''}`} aria-label={label} title={label} disabled={!ready}
      aria-pressed={pressed} onClick={callback}>{child}</button>
  const mainGroups = [
    { label: t('fileMenu'), groups: file }, { label: editing.editLabel, groups: editing.edit },
    { label: editing.formatLabel, groups: editing.format }, { label: t('insert'), groups: editing.insertion },
    { label: t('templates'), groups: templates }, { label: t('toolsMenu'), groups: toolGroups },
    { label: editing.viewLabel, groups: editing.view }, { label: t('helpMenu'), groups: help }
  ]
  return <>
    <div className="web-navigation">
      <span className="web-brand">Tylina</span>
      <nav aria-label={t('mainMenu')} className="web-full-menu" data-focus-return-target="web-compact-menu">
        {mainGroups.map((group, index) => <Menu key={group.label} {...group} triggerId={index === 0 ? 'web-file-menu' : undefined} restoreEditor={restoreEditor} />)}
      </nav>
      <nav aria-label={t('mainMenu')} className="web-compact-menu" data-focus-return-target="web-file-menu">
        <Menu label={t('mainMenu')} triggerId="web-compact-menu" groups={[mainGroups]} restoreEditor={restoreEditor} />
      </nav>
    </div>
    <div className="web-document-identity">
      <span className="web-document-title" title={title}>{title}</span>
    </div>
    <div className="web-view-controls">
      {toolButton(t('sidebar'), <IconLayoutSidebar {...icon} />, () => menus.commands.setSidebarVisible.emit(!displayState.sidebarVisible), displayState.sidebarVisible)}
      {toolButton(t('split'), <IconColumns2 {...icon} />, () => menus.commands.setSplitView.emit(!displayState.splitView), displayState.splitView)}
      {toolButton(t('slides'), <IconPresentation {...icon} />, () => menus.commands.setSlidesMode.emit(!displayState.slidesMode), displayState.slidesMode, true)}
      <button type="button" className="web-icon-button web-secondary-control" aria-label={t('history')} title={t('history')}
        disabled={!fileState.canShowHistory} onClick={() => browser.history.show()}><IconHistory {...icon} /></button>
      {toolButton(t('settings'), <IconSettings {...icon} />, () => { void host.editorSettings?.showSettings() })}
    </div>
  </>
}

export function mountToolbar(element: HTMLElement, browser: Browser, onError: Props['onError']) {
  const root = createRoot(element)
  const focus = createMenuFocus(element)
  root.render(<Toolbar browser={browser} onError={onError} restoreEditor={focus.restore} />)
  const disposeShortcuts = mountShortcuts(browser, onError)
  return () => { disposeShortcuts(); root.unmount(); focus.dispose() }
}
