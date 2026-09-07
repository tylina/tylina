import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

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

type MenuLevel = { item: MenuItem; anchor: HTMLButtonElement }

/** Desktop menus cascade; narrow screens use the same commands in one panel. */
export function Menu({ label, groups, restoreEditor, triggerId, icon }: {
  label: string; groups: MenuItem[][]; restoreEditor(): void; triggerId?: string; icon?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const [path, setPath] = useState<MenuLevel[]>([])
  const [compact, setCompact] = useState(() => window.innerWidth <= 780)
  const root = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null)
  const focusNext = useRef(true)
  const restoreLabel = useRef<string | null>(null)
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const id = useId()
  const cancelHover = () => { if (hoverTimer.current) clearTimeout(hoverTimer.current); hoverTimer.current = null }
  const close = (restore: boolean) => {
    cancelHover(); restoreLabel.current = null; setOpen(false); setPath([])
    if (restore) {
      const target = trigger.current?.getClientRects().length ? trigger.current :
        document.getElementById(window.innerWidth <= 780 ? 'web-compact-menu' : 'web-file-menu')
      target?.focus({ preventScroll: true })
    }
  }
  const back = (depth: number) => {
    cancelHover(); focusNext.current = false
    if (compact) restoreLabel.current = path[depth - 1]?.item.label ?? null
    else path[depth - 1]?.anchor.focus({ preventScroll: true })
    setPath(path.slice(0, depth - 1))
  }
  const select = (item: MenuItem, anchor: HTMLButtonElement, depth: number, hover = false) => {
    cancelHover()
    if (item.disabled) return
    if (item.groups) {
      focusNext.current = !hover
      setPath((current) => current[depth]?.anchor === anchor && hover ? current : [...current.slice(0, depth), { item, anchor }])
    } else if (!hover) {
      close(true)
      if (item.focus === 'editor') restoreEditor()
      item.action?.()
    } else setPath((current) => current.length > depth ? current.slice(0, depth) : current)
  }
  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) close(false) }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return
      event.preventDefault(); event.stopImmediatePropagation()
      if (!compact && path.length) back(path.length)
      else close(true)
    }
    const resize = () => { setCompact(window.innerWidth <= 780); close(true) }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape, true)
    window.addEventListener('resize', resize)
    return () => {
      document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape, true)
      window.removeEventListener('resize', resize)
    }
  }, [open, path, compact])
  useEffect(() => cancelHover, [])
  const levels = [{ label, groups, anchor: trigger.current }, ...path.map(({ item, anchor }) => ({ ...item, anchor }))]
  return <div className="web-menu" ref={root}>
    <button type="button" ref={trigger} id={triggerId} className={icon ? 'web-icon-button' : undefined}
      aria-label={label} title={icon ? label : undefined} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}
      onClick={() => { if (open) close(true); else { setCompact(window.innerWidth <= 780); focusNext.current = true; setOpen(true) } }}
      onKeyDown={(event) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); focusNext.current = true; setOpen(true) }
      }}>{icon ?? label}</button>
    {open && levels.map((level, depth) => compact && depth !== path.length ? null : <MenuPanel
      key={compact ? 'compact' : depth} id={depth === 0 || compact ? id : `${id}-${depth}`} label={level.label}
      groups={level.groups ?? []} anchor={compact ? trigger.current : level.anchor} depth={depth} compact={compact}
      restoreLabel={restoreLabel} focusOnOpen={focusNext.current} selected={path[depth]?.item} onBack={() => back(depth)} onClose={() => close(true)}
      onSelect={(item, anchor) => select(item, anchor, depth)} onHover={(item, anchor) => {
        if (compact) return
        cancelHover()
        hoverTimer.current = setTimeout(() => select(item, anchor, depth, true), 180)
      }} cancelHover={cancelHover} />)}
  </div>
}

function MenuPanel({ id, label, groups, anchor, depth, compact, focusOnOpen, restoreLabel, selected, onBack, onClose, onSelect, onHover, cancelHover }: {
  id: string; label: string; groups: MenuItem[][]; anchor: HTMLElement | null; depth: number; compact: boolean
  restoreLabel: { current: string | null }; focusOnOpen: boolean; selected?: MenuItem; onBack(): void; onClose(): void
  onSelect(item: MenuItem, anchor: HTMLButtonElement): void
  onHover(item: MenuItem, anchor: HTMLButtonElement): void; cancelHover(): void
}) {
  const panel = useRef<HTMLDivElement>(null), search = useRef({ text: '', time: 0 })
  const items = () => [...panel.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []]
  useLayoutEffect(() => {
    if (!panel.current || !anchor) return
    const rect = anchor.getBoundingClientRect(), node = panel.current
    const nested = !compact && depth > 0
    const left = nested ? (rect.right + node.offsetWidth + 4 <= window.innerWidth - 8 ? rect.right + 4 : rect.left - node.offsetWidth - 4) : rect.left
    node.style.left = `${Math.max(8, Math.min(left, window.innerWidth - node.offsetWidth - 8))}px`
    node.style.top = `${Math.max(8, Math.min(nested ? rect.top - 4 : rect.bottom + 5, window.innerHeight - node.offsetHeight - 8))}px`
    const restored = compact && restoreLabel.current ? items().find((button) => button.getAttribute('aria-label') === restoreLabel.current) : null
    if (restored) { restored.focus({ preventScroll: true }); restoreLabel.current = null }
    else if (focusOnOpen) items()[compact && depth ? 1 : 0]?.focus({ preventScroll: true })
    search.current = { text: '', time: 0 }
  }, [anchor, label, compact])
  return <div className="web-menu-panel" id={id} role="menu" aria-label={label} ref={panel}
    onPointerEnter={cancelHover} onScroll={() => { if (selected) { cancelHover(); onClose() } }}
    onKeyDown={(event) => {
      if (event.nativeEvent.isComposing) return
      if (event.key === 'Tab') { event.preventDefault(); onClose(); return }
      if (event.key === 'ArrowLeft' && depth) { event.preventDefault(); onBack(); return }
      const buttons = items(), index = buttons.indexOf(document.activeElement as HTMLButtonElement)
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
    {compact && depth > 0 && <button type="button" role="menuitem" aria-label={label} className="web-menu-back"
      onClick={onBack}><span aria-hidden="true">‹</span><span>{label}</span></button>}
    {groups.filter((group) => group.length > 0).map((group, index) => <div role="group" key={index}>
      {group.map((item) => <button type="button" key={item.label} role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
        aria-label={item.label} aria-checked={item.checked} aria-haspopup={item.groups ? 'menu' : undefined}
        aria-expanded={item.groups ? selected === item : undefined} disabled={item.disabled}
        onPointerEnter={(event) => { if (event.pointerType === 'mouse') onHover(item, event.currentTarget) }}
        onClick={(event) => onSelect(item, event.currentTarget)}>
        <span className="web-menu-icon" aria-hidden="true">{item.icon}</span><span>{item.label}</span><kbd>{item.shortcut}</kbd>
        {item.checked && <span aria-hidden="true">✓</span>}{item.groups && <span aria-hidden="true">›</span>}
      </button>)}
    </div>)}
  </div>
}
