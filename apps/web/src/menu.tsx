import { useEffect, useId, useRef, useState, type ReactNode } from 'react'

export interface MenuItem {
  label: string
  action(): void
  icon?: ReactNode
  shortcut?: string
  disabled?: boolean
  checked?: boolean
}

/** Menu focus belongs to the trigger again before an action opens a document tool. */
export function Menu({ label, groups }: { label: string; groups: MenuItem[][] }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const id = useId()
  const close = (restore: boolean) => { setOpen(false); if (restore) trigger.current?.focus() }
  const items = () => [...panel.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []]

  useEffect(() => {
    if (!open) return
    const bounds = trigger.current!.getBoundingClientRect()
    panel.current!.style.top = `${bounds.bottom + 8}px`
    panel.current!.style.left = `${Math.max(8, Math.min(bounds.left, window.innerWidth - panel.current!.offsetWidth - 8))}px`
    items()[0]?.focus()
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) close(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true) }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape, true)
    const resize = () => close(false)
    window.addEventListener('resize', resize)
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape, true); window.removeEventListener('resize', resize) }
  }, [open])

  return <div className="web-menu" ref={root}>
    <button ref={trigger} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}
      onClick={() => setOpen(!open)} onKeyDown={(event) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setOpen(true) }
      }}>{label}</button>
    {open && <div className="web-menu-panel" id={id} role="menu" aria-label={label} ref={panel}
      onKeyDown={(event) => {
        if (event.key === 'Tab') { close(false); return }
        const buttons = items()
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
        const target = event.key === 'ArrowDown' ? (index + 1) % buttons.length
          : event.key === 'ArrowUp' ? (index + buttons.length - 1) % buttons.length
            : event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : null
        if (target !== null) { event.preventDefault(); buttons[target]?.focus() }
      }}>
      {groups.filter((group) => group.length > 0).map((group, index) => <div role="group" key={index}>
        {group.map((item) => <button key={item.label} role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
          aria-label={item.label} aria-checked={item.checked} disabled={item.disabled} onClick={() => { close(true); item.action() }}>
          <span className="web-menu-icon" aria-hidden="true">{item.icon}</span>
          <span>{item.label}</span><kbd>{item.shortcut}</kbd>
          {item.checked && <span aria-hidden="true">✓</span>}
        </button>)}
      </div>)}
    </div>}
  </div>
}
