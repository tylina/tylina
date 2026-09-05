import { translateBrowser, type BrowserTranslationKey, type createBrowserHost } from '@tylina/browser-host'

export function mountToolbar(element: HTMLElement, browser: Awaited<ReturnType<typeof createBrowserHost>>, onError: (error: unknown) => void) {
  const { menus, host } = browser
  const title = document.createElement('span')
  title.className = 'web-brand'
  title.textContent = 'Tylina'
  element.append(title)
  const labels = new Map<HTMLButtonElement, BrowserTranslationKey>()
  const button = (label: BrowserTranslationKey, action: () => void) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = translateBrowser(label)
    labels.set(button, label)
    button.onclick = action
    element.append(button)
    return button
  }
  button('new', () => menus.commands.newDraft.emit())
  button('open', () => menus.commands.openWorkspaceItem.emit('file'))
  button('importFolder', () => menus.commands.openWorkspaceItem.emit('workspace'))
  const save = button('save', () => { void browser.lifecycle.flush().catch(onError) })
  const copy = button('saveCopy', () => menus.commands.saveWorkspaceAs.emit())
  button('downloadZip', () => { void browser.downloadWorkspace().catch(onError) })
  const spacer = document.createElement('span')
  spacer.className = 'web-toolbar-spacer'
  element.append(spacer)
  const status = document.createElement('span')
  status.className = 'web-save-status'
  status.setAttribute('role', 'status')
  element.append(status)
  button('find', () => menus.commands.find.emit())
  button('insert', () => browser.tools.commands.quickInsert.emit())
  button('fonts', () => browser.tools.commands.fonts.emit())
  button('statistics', () => browser.tools.commands.statistics.emit())
  const split = button('split', () => menus.commands.setSplitView.emit(!menus.getState().displayState.splitView))
  const sidebar = button('sidebar', () => menus.commands.setSidebarVisible.emit(!menus.getState().displayState.sidebarVisible))
  button('settings', () => { void host.editorSettings?.showSettings() })
  const update = () => {
    const { displayState, fileState } = menus.getState()
    labels.forEach((key, button) => { button.disabled = !browser.lifecycle.isReady() && key !== 'settings' })
    save.disabled = !browser.lifecycle.isReady() || !fileState.canSave
    copy.disabled = !browser.lifecycle.isReady() || !fileState.canSave
    split.setAttribute('aria-pressed', String(displayState.splitView))
    sidebar.setAttribute('aria-pressed', String(displayState.sidebarVisible))
    status.textContent = translateBrowser(!browser.lifecycle.isReady() ? 'loading' : browser.lifecycle.hasPendingChanges() ? 'unsaved' : 'saved')
    labels.forEach((key, button) => { button.textContent = translateBrowser(key) })
  }
  const localeObserver = new MutationObserver(update)
  localeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] })
  const dispose = menus.subscribe(update)
  const disposeStatus = browser.lifecycle.subscribe(update)
  const shortcut = (event: KeyboardEvent) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey) return
    const key = event.key.toLowerCase()
    if (key === 's') { event.preventDefault(); if (event.shiftKey) menus.commands.saveWorkspaceAs.emit(); else void browser.lifecycle.flush().catch(onError) }
    else if (key === 'o') { event.preventDefault(); menus.commands.openWorkspaceItem.emit(event.shiftKey ? 'workspace' : 'file') }
    else if (key === ',') { event.preventDefault(); void host.editorSettings?.showSettings() }
  }
  window.addEventListener('keydown', shortcut)
  update()
  return () => { dispose(); disposeStatus(); localeObserver.disconnect(); window.removeEventListener('keydown', shortcut); element.replaceChildren() }
}
