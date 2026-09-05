import { useEffect, useReducer, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { IconSearch, IconSettings, IconLayoutSidebar, IconColumns2, IconFilePlus,
  IconFolderOpen, IconDownload, IconDeviceFloppy, IconCopy, IconTypography, IconChartBar,
  IconMath, IconTable, IconSchema, IconPlus, IconFileSettings, IconPackage, IconPresentation, IconHistory } from '@tabler/icons-react'
import { translateBrowser as t, type createBrowserHost } from '@tylina/browser-host'
import { createWorkspacePathBasename } from '@tylina/editor-host/workspace-path'
import { Menu, type MenuItem } from './menu'

type Browser = Awaited<ReturnType<typeof createBrowserHost>>
type Props = { browser: Browser; onError(error: unknown): void }
const icon = { size: 16, stroke: 1.65, 'aria-hidden': true as const }

function Toolbar({ browser, onError }: Props) {
  const { menus, tools, lifecycle, host } = browser
  const [, update] = useReducer((value: number) => value + 1, 0)
  useEffect(() => {
    const unsubscribers = [menus.subscribe(update), lifecycle.subscribe(update), browser.templates.library.subscribe(update)]
    const observer = new MutationObserver(update)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] })
    return () => { unsubscribers.forEach((dispose) => dispose()); observer.disconnect() }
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
      action(t('importFolder'), () => menus.commands.openWorkspaceItem.emit('workspace'))],
    [action(t('save'), () => { void lifecycle.save().catch(onError) }, <IconDeviceFloppy {...icon} />, `${mod}S`),
      ...(host.workspaceNavigation === false ? [] : [action(t('saveCopy'), () => menus.commands.saveWorkspaceAs.emit(), <IconCopy {...icon} />, `⇧${mod}S`)]),
      action(t('downloadZip'), () => { void browser.downloadWorkspace().catch(onError) }, <IconDownload {...icon} />)],
    [{ ...action(t('history'), browser.history.show, <IconHistory {...icon} />), disabled: !fileState.canShowHistory }],
    [action(t('exportPdf'), browser.exports.quickPdf, <IconDownload {...icon} />),
      action(t('exportTool'), browser.exports.show)]
  ]
  const insert = [
    [action(t('quickInsert'), () => tools.commands.quickInsert.emit(), <IconPlus {...icon} />),
      action(t('math'), () => tools.commands.math.emit(), <IconMath {...icon} />),
      action(t('table'), () => tools.commands.table.emit(), <IconTable {...icon} />)],
    [action(t('mermaid'), () => tools.commands.mermaid.emit(), <IconSchema {...icon} />),
      action('Quiver', () => tools.commands.quiver.emit()),
      action(t('theorem'), () => tools.commands.theorem.emit()),
      action(t('reuse'), () => tools.commands.documentReuse.emit())]
  ]
  const toolGroups = [
    [action(t('fonts'), () => tools.commands.fonts.emit(), <IconTypography {...icon} />),
      action(t('statistics'), () => tools.commands.statistics.emit(), <IconChartBar {...icon} />)],
    [action(t('documentSetup'), () => tools.commands.documentSetup.emit(), <IconFileSettings {...icon} />),
      action(t('packages'), () => tools.commands.packagePrefix.emit(), <IconPackage {...icon} />),
      { ...action(t('slides'), () => menus.commands.setSlidesMode.emit(!displayState.slidesMode), <IconPresentation {...icon} />),
        checked: displayState.slidesMode },
      action(t('presenter'), browser.presenter.show, <IconPresentation {...icon} />, 'F5')],
    [action(t('find'), () => menus.commands.find.emit(), <IconSearch {...icon} />, `${mod}F`),
      { ...action(t('settings'), () => { void host.editorSettings?.showSettings() }, <IconSettings {...icon} />, `${mod},`), disabled: false }]
  ]
  const library = browser.templates.library.read()
  const templates = [
    [action(t('browseTemplates'), () => browser.templates.show(null))],
    library.favoriteTemplates.map((item) => action(item.name, () => browser.templates.show({ spec: item.spec }))),
    library.recentTemplates.filter((item) => !library.favoriteTemplateSpecs.includes(item.spec))
      .map((item) => action(item.name, () => browser.templates.show({ spec: item.spec })))
  ]
  const toolButton = (label: string, child: ReactNode, callback: () => void, pressed?: boolean, secondary = false) =>
    <button type="button" className={`web-icon-button${secondary ? ' web-secondary-control' : ''}`} aria-label={label} title={label} disabled={!ready}
      aria-pressed={pressed} onClick={callback}>{child}</button>
  return <>
    <div className="web-navigation">
      <span className="web-brand">Tylina</span>
      <nav aria-label={t('mainMenu')}><Menu label={t('fileMenu')} groups={file} />
        <Menu label={t('insert')} groups={insert} /><Menu label={t('templates')} groups={templates} />
        <Menu label={t('toolsMenu')} groups={toolGroups} /></nav>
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
  root.render(<Toolbar browser={browser} onError={onError} />)
  const shortcut = (event: KeyboardEvent) => {
    if (event.key === 'F5' && !event.isComposing && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault(); if (browser.lifecycle.isReady()) browser.presenter.show(); return
    }
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.isComposing) return
    const key = event.key.toLowerCase()
    if (key === 's') { event.preventDefault(); if (event.shiftKey && browser.host.workspaceNavigation !== false) browser.menus.commands.saveWorkspaceAs.emit(); else void browser.lifecycle.save().catch(onError) }
    else if (key === 'o' && browser.host.workspaceNavigation !== false) { event.preventDefault(); browser.menus.commands.openWorkspaceItem.emit(event.shiftKey ? 'workspace' : 'file') }
    else if (key === ',') { event.preventDefault(); void browser.host.editorSettings?.showSettings() }
  }
  window.addEventListener('keydown', shortcut)
  return () => { window.removeEventListener('keydown', shortcut); root.unmount() }
}
