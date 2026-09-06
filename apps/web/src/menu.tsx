import { useEffect, useId, useRef, useState, type ReactNode } from 'react'

export interface MenuItem {
  label: string
  action?(): void
  groups?: MenuItem[][]
  focus?: 'editor'
  icon?: ReactNode
  shortcut?: string
  disabled?: boolean
  checked?: boolean
}

/** Submenus remain within the viewport, including on narrow touch screens. */
export function Menu({ label, groups, restoreEditor, triggerId, icon }: {
  label: string; groups: MenuItem[][]; restoreEditor(): void; triggerId?: string; icon?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const [path, setPath] = useState<MenuItem[]>([])
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const search = useRef({ text: '', time: 0 })
  const id = useId()
  const close = (restore: boolean) => { setOpen(false); setPath([]); if (restore) trigger.current?.focus({ preventScroll: true }) }
  const items = () => [...panel.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []]
  const current = path.at(-1)
  const visible = current?.groups ?? groups
  const select = (item: MenuItem) => {
    if (item.groups) { setPath([...path, item]); return }
    close(true)
    if (item.focus === 'editor') restoreEditor()
    item.action?.()
  }

  useEffect(() => {
    if (!open) return
    const bounds = trigger.current!.getBoundingClientRect()
    panel.current!.style.top = `${bounds.bottom + 5}px`
    panel.current!.style.left = `${Math.max(8, Math.min(bounds.left, window.innerWidth - panel.current!.offsetWidth - 8))}px`
    const buttons = items()
    buttons[current ? 1 : 0]?.focus()
    search.current = { text: '', time: 0 }
  }, [open, current])

  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) close(false) }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing) { event.preventDefault(); event.stopImmediatePropagation(); close(true) }
    }
    const resize = () => close(false)
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape, true)
    window.addEventListener('resize', resize)
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape, true); window.removeEventListener('resize', resize) }
  }, [open])

  return <div className="web-menu" ref={root}>
    <button type="button" ref={trigger} id={triggerId} className={icon ? 'web-icon-button' : undefined}
      aria-label={label} title={icon ? label : undefined} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}
      onClick={() => open ? close(true) : setOpen(true)} onKeyDown={(event) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setOpen(true) }
      }}>{icon ?? label}</button>
    {open && <div className="web-menu-panel" id={id} role="menu" aria-label={current?.label ?? label} ref={panel}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Tab') { event.preventDefault(); close(true); return }
        if (event.key === 'ArrowLeft' && path.length) { event.preventDefault(); setPath(path.slice(0, -1)); return }
        const buttons = items()
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
        if (event.key === 'ArrowRight') {
          if (buttons[index]?.getAttribute('aria-haspopup') === 'menu') { event.preventDefault(); buttons[index].click() }
          return
        }
        let target = event.key === 'ArrowDown' ? (index + 1) % buttons.length
          : event.key === 'ArrowUp' ? (index + buttons.length - 1) % buttons.length
            : event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : null
        if (event.key.length === 1 && event.key !== ' ' && !event.metaKey && !event.ctrlKey && !event.altKey) {
          const now = performance.now()
          search.current = { text: (now - search.current.time < 700 ? search.current.text : '') + event.key.toLocaleLowerCase(), time: now }
          target = buttons.findIndex((button) => button.getAttribute('aria-label')?.toLocaleLowerCase().startsWith(search.current.text))
        }
        if (target !== null) { event.preventDefault(); buttons[target]?.focus() }
      }}>
      {current && <button type="button" role="menuitem" aria-label={current.label} className="web-menu-back"
        onClick={() => setPath(path.slice(0, -1))}><span aria-hidden="true">‹</span><span>{current.label}</span></button>}
      {visible.filter((group) => group.length > 0).map((group, index) => <div role="group" key={index}>
        {group.map((item) => <button type="button" key={item.label} role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
          aria-label={item.label} aria-checked={item.checked} aria-haspopup={item.groups ? 'menu' : undefined}
          disabled={item.disabled} onClick={() => select(item)}>
          <span className="web-menu-icon" aria-hidden="true">{item.icon}</span>
          <span>{item.label}</span><kbd>{item.shortcut}</kbd>
          {item.checked && <span aria-hidden="true">✓</span>}{item.groups && <span aria-hidden="true">›</span>}
        </button>)}
      </div>)}
    </div>}
  </div>
}
