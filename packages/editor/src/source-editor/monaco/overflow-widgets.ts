import type * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

export interface MonacoOverflowWidgetsHost {
  domNode: HTMLDivElement
  dispose(): void
}

export type MonacoOverflowWidgetsOwner =
  | 'source-editor'
  | 'source-lens'
  | 'document-preamble'

export function createMonacoOverflowWidgetsHost({
  parent,
  owner
}: {
  parent: HTMLElement
  owner: MonacoOverflowWidgetsOwner
}): MonacoOverflowWidgetsHost {
  const domNode = document.createElement('div')
  domNode.className = 'monaco-editor tylinaMonacoOverflowWidgets'
  domNode.dataset.monacoOverflowOwner = owner

  const syncTheme = (): void => {
    const isDark = document.documentElement.dataset.theme === 'dark'
    domNode.classList.toggle('vs', !isDark)
    domNode.classList.toggle('vs-dark', isDark)
  }
  syncTheme()
  window.addEventListener('tylina:color-theme-changed', syncTheme)
  parent.append(domNode)

  return {
    domNode,
    dispose() {
      window.removeEventListener('tylina:color-theme-changed', syncTheme)
      domNode.remove()
    }
  }
}

export function isMonacoOverflowWidgetOwnedBy(
  target: EventTarget | null,
  owner: MonacoOverflowWidgetsOwner
): boolean {
  return (
    target instanceof Element &&
    target.closest<HTMLElement>('[data-monaco-overflow-owner]')?.dataset
      .monacoOverflowOwner === owner
  )
}

export function bindMonacoOverflowWidgetCommands({
  editor,
  domNode
}: {
  editor: monaco.editor.IStandaloneCodeEditor
  domNode: HTMLElement
}): monaco.IDisposable {
  const handleKeyDown = (event: KeyboardEvent): void => {
    const command = createMonacoOverflowWidgetCommand(event)
    if (!command) {
      return
    }

    event.preventDefault()
    event.stopPropagation()
    editor.trigger('tylina-monaco-overflow-widget', command, null)
  }

  domNode.addEventListener('keydown', handleKeyDown)
  return {
    dispose() {
      domNode.removeEventListener('keydown', handleKeyDown)
    }
  }
}

export function createMonacoOverflowWidgetCommand(
  event: Pick<KeyboardEvent, 'isComposing' | 'key' | 'target'>
): 'acceptRenameInput' | 'cancelRenameInput' | null {
  if (
    event.isComposing ||
    !(event.target instanceof Element) ||
    !event.target.classList.contains('rename-input')
  ) {
    return null
  }

  if (event.key === 'Enter') {
    return 'acceptRenameInput'
  }
  if (event.key === 'Escape') {
    return 'cancelRenameInput'
  }
  return null
}
