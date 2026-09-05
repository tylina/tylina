import type { createBrowserHost } from '@tylina/browser-host'
import { FORMAT_MENU_GROUPS } from '@tylina/editor-host/format-menu'

type Browser = Awaited<ReturnType<typeof createBrowserHost>>

/** Browser-reserved editing shortcuts are captured only in an editor surface. */
export function mountShortcuts(browser: Browser, onError: (error: unknown) => void) {
  const mac = navigator.platform.toLowerCase().includes('mac')
  const shortcut = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || event.altKey && !(event.shiftKey && event.code === 'KeyF')) return
    const target = event.target instanceof Element ? event.target : null
    if (target?.closest('[aria-modal="true"], dialog, [role="menu"]')) return
    const primary = mac ? event.metaKey : event.ctrlKey
    const editor = Boolean(target?.closest('.monaco-editor, [data-testid="document-input-bridge"]'))
    const { commands } = browser.editor
    if (editor && primary && !event.altKey && browser.lifecycle.isReady()) {
      const codeKeys: Record<string, string> = { Equal: '=', Minus: '-', BracketLeft: '[', BracketRight: ']' }
      const key = codeKeys[event.code] ?? event.key.toUpperCase()
      for (const { command, accelerator } of FORMAT_MENU_GROUPS.flat()) {
        const parts = accelerator.split('+')
        if (parts.at(-1) === key && parts.includes('Shift') === event.shiftKey) {
          event.preventDefault(); event.stopImmediatePropagation(); commands.format.emit(command); return
        }
      }
      if (event.code === 'KeyP' && !event.shiftKey) {
        event.preventDefault(); event.stopImmediatePropagation(); commands.togglePreambleArea.emit(); return
      }
    }
    if (editor && event.altKey && event.shiftKey && event.code === 'KeyF' && !primary) {
      event.preventDefault(); event.stopImmediatePropagation(); commands.formatDocument.emit(); return
    }
    if (event.key === 'F5' && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault(); if (browser.lifecycle.isReady()) browser.presenter.show(); return
    }
    if (!primary || event.altKey) return
    const key = event.key.toLowerCase()
    if (key === 's') {
      event.preventDefault()
      if (event.shiftKey && browser.host.workspaceNavigation !== false) browser.menus.commands.saveWorkspaceAs.emit()
      else void browser.lifecycle.save().catch(onError)
    } else if (key === 'o' && browser.host.workspaceNavigation !== false) {
      event.preventDefault(); browser.menus.commands.openWorkspaceItem.emit(event.shiftKey ? 'workspace' : 'file')
    } else if (key === 'a' && event.shiftKey) { event.preventDefault(); browser.agent.show() }
    else if (key === ',') { event.preventDefault(); void browser.host.editorSettings?.showSettings() }
  }
  window.addEventListener('keydown', shortcut, true)
  return () => window.removeEventListener('keydown', shortcut, true)
}
