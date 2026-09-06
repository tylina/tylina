import { useEffect, useRef, type RefObject } from 'react'

/** Keep keyboard navigation in the active dialog and restore its invoking control. */
export function useDialogFocus(open: boolean, ref: RefObject<HTMLElement | null>, onClose: () => void, returnFocus?: HTMLElement | null) {
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const dialog = ref.current
    if (!open || !dialog) return
    const previous = returnFocus ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null)
    const replacementId = previous?.closest('[data-focus-return-target]')?.getAttribute('data-focus-return-target')
    const entry = dialog.querySelector<HTMLElement>('[data-dialog-autofocus]')
      ?? dialog.querySelector<HTMLElement>('input:not([hidden])')
      ?? dialog.querySelector<HTMLElement>('button') ?? dialog
    entry.focus()
    const keydown = (event: KeyboardEvent) => {
      if (event.isComposing) return
      const active = document.activeElement
      const owner = active?.closest('[aria-modal="true"]')
      if (owner && owner !== dialog) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        close.current()
      } else if (event.key === 'Tab') {
        const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled):not([hidden]), textarea:not(:disabled), select:not(:disabled), a[href], [tabindex]'
        )).filter((element) => element.tabIndex >= 0 && element.getClientRects().length > 0)
        const first = focusable[0]
        const last = focusable.at(-1)
        if (!dialog.contains(active) || (event.shiftKey ? active === first : active === last)) {
          event.preventDefault()
          const target = event.shiftKey ? last : first
          target?.focus()
        }
      }
    }
    window.addEventListener('keydown', keydown, true)
    return () => {
      window.removeEventListener('keydown', keydown, true)
      const target = previous?.isConnected && (!replacementId || previous.getClientRects().length > 0)
        ? previous : replacementId ? document.getElementById(replacementId) : null
      target?.focus({ preventScroll: true })
    }
  }, [open, ref, returnFocus])
}
