/** Menus borrow focus without changing the editor's selection or Lens draft. */
export function createMenuFocus(toolbar: HTMLElement) {
  let previous: HTMLElement | null = null
  const capture = (event: FocusEvent) => {
    if (event.target instanceof HTMLElement && !toolbar.contains(event.target) &&
      !event.target.closest('[role=dialog], dialog, [role=menu]')) previous = event.target
  }
  const active = document.activeElement
  if (active instanceof HTMLElement && !toolbar.contains(active)) previous = active
  document.addEventListener('focusin', capture, true)
  toolbar.dataset.sourceLensOwned = 'true'
  return {
    restore() { if (previous?.isConnected) previous.focus({ preventScroll: true }) },
    dispose() { document.removeEventListener('focusin', capture, true); delete toolbar.dataset.sourceLensOwned }
  }
}
