export interface ContextMenuItem<T> { label: string; value: T; disabled?: boolean }

/** A context popup owns focus until selection, Escape or an outside pointer action. */
export function showBrowserContextMenu<T>(items: ContextMenuItem<T>[], point: { x: number; y: number }, signal: AbortSignal): Promise<T | null> {
  return new Promise((resolve) => {
    if (signal.aborted) { resolve(null); return }
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const menu = document.createElement('div')
    menu.className = 'tylina-context-menu'
    menu.setAttribute('role', 'menu')
    menu.setAttribute('data-source-lens-owned', 'true')
    let closed = false
    const close = (value: T | null = null, restore = true) => {
      if (closed) return
      closed = true
      menu.remove()
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('keydown', keyboard, true)
      window.removeEventListener('resize', cancel)
      signal.removeEventListener('abort', cancel)
      if (restore && previous?.isConnected) previous.focus({ preventScroll: true })
      resolve(value)
    }
    const cancel = () => close()
    const outside = (event: PointerEvent) => { if (!menu.contains(event.target as Node)) close(null, false) }
    const keyboard = (event: KeyboardEvent) => {
      if (event.isComposing) return
      if (event.key === 'Escape' || event.key === 'Tab') {
        event.preventDefault(); event.stopImmediatePropagation(); close(); return
      }
      const buttons = [...menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
      const current = buttons.indexOf(document.activeElement as HTMLButtonElement)
      const index = event.key === 'ArrowDown' ? (current + 1) % buttons.length
        : event.key === 'ArrowUp' ? (current + buttons.length - 1) % buttons.length
          : event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : null
      if (index !== null) { event.preventDefault(); event.stopImmediatePropagation(); buttons[index]?.focus() }
    }
    for (const item of items) {
      const button = document.createElement('button')
      button.type = 'button'; button.setAttribute('role', 'menuitem'); button.textContent = item.label
      button.disabled = item.disabled ?? false
      button.onclick = () => close(item.value)
      menu.append(button)
    }
    document.body.append(menu)
    menu.style.left = `${Math.max(8, Math.min(point.x, innerWidth - menu.offsetWidth - 8))}px`
    menu.style.top = `${Math.max(8, Math.min(point.y, innerHeight - menu.offsetHeight - 8))}px`
    menu.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', keyboard, true)
    window.addEventListener('resize', cancel)
    signal.addEventListener('abort', cancel, { once: true })
  })
}
