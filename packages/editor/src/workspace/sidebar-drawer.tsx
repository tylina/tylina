import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
import { useI18n } from '../app/locale'
import { useCompactViewport } from '../app/compact-viewport'

const DrawerCloseContext = createContext<(() => void) | null>(null)

export function WorkspaceSidebarDrawerClose() {
  const onClose = useContext(DrawerCloseContext)
  const { t } = useI18n()
  return onClose ? <button className="workspaceSidebarDrawerClose" type="button"
    aria-label={t('workspace.close')} title={t('workspace.close')}
    onClick={onClose}><IconX size={18} stroke={1.7} /></button> : null
}

/** Keep the same sidebar instance and state while it becomes a narrow-screen drawer. */
export function WorkspaceSidebarDrawer({ open, onClose, children }: {
  open: boolean; onClose(): void; children: ReactNode
}) {
  const compact = useCompactViewport()
  const panel = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const element = panel.current
    if (!compact || !open || !element) return
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (!element.contains(previous)) element.querySelector<HTMLButtonElement>('.workspaceSidebarDrawerClose')?.focus({ preventScroll: true })
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || !element.contains(document.activeElement)) return
      if (event.key === 'Escape') {
        event.preventDefault()
        close.current()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      if ((element.contains(document.activeElement) || document.activeElement === document.body) && previous?.isConnected) {
        previous.focus({ preventScroll: true })
      }
    }
  }, [compact, open])
  return <div className="workspaceSidebarDrawer" data-open={open ? 'true' : 'false'} ref={panel}>
    {compact && open ? <>
      <div className="workspaceSidebarDrawerBackdrop" aria-hidden="true" onPointerDown={() => close.current()} />
    </> : null}
    <DrawerCloseContext.Provider value={compact && open ? onClose : null}>
      {children}
    </DrawerCloseContext.Provider>
  </div>
}
