import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import IconChevronDown from '@tabler/icons-react/dist/esm/icons/IconChevronDown.mjs'
import IconDots from '@tabler/icons-react/dist/esm/icons/IconDots.mjs'
import IconFolder from '@tabler/icons-react/dist/esm/icons/IconFolder.mjs'
import IconFolderPlus from '@tabler/icons-react/dist/esm/icons/IconFolderPlus.mjs'
import IconCheck from '@tabler/icons-react/dist/esm/icons/IconCheck.mjs'
import { useI18n } from '../app/locale'
import { useEditorHost } from '../app/editor-host'
import { useDialogFocus } from '../app/use-dialog-focus'
import { collectionEntries, collectionEntryId, workspaceDateSections, type WorkspaceCollection } from './collections-model'
import { useWorkspaceCollections } from './collections-storage'
import type { WorkspaceSidebarRecentEntry } from './ui-model'

type GroupDialog = { kind: 'create'; entry?: WorkspaceSidebarRecentEntry } |
  { kind: 'rename'; group: WorkspaceCollection } | { kind: 'remove'; group: WorkspaceCollection | null } | { kind: 'move'; entry: WorkspaceSidebarRecentEntry }
const dragType = 'application/x-tylina-workspace-entry'

export function WorkspaceCollectionList({ entries, allEntries, searchQuery, newGroupRequest, moveEntry, onMoveClose, onDeleteEntry, renderItem }: {
  entries: WorkspaceSidebarRecentEntry[]; allEntries: WorkspaceSidebarRecentEntry[]; searchQuery: string
  newGroupRequest: number; moveEntry: WorkspaceSidebarRecentEntry | null; onMoveClose(): void
  onDeleteEntry(entry: WorkspaceSidebarRecentEntry): Promise<void>
  renderItem(entry: WorkspaceSidebarRecentEntry): ReactNode
}) {
  const { t, locale } = useI18n(), library = useWorkspaceCollections()
  const query = searchQuery.trim().toLocaleLowerCase(), searching = Boolean(query)
  const matchedIds = new Set(entries.map((entry) => entry.id))
  const visibleEntries = searching ? allEntries.filter((entry) => matchedIds.has(entry.id) || library.state.groups.some((group) =>
    group.id === library.state.assignments[collectionEntryId(entry)] && group.name.toLocaleLowerCase().includes(query))) : entries
  const previousRequest = useRef(newGroupRequest)
  const [dialog, setDialog] = useState<GroupDialog | null>(null)
  const [menu, setMenu] = useState<{ group: WorkspaceCollection | null; x: number; y: number } | null>(null)
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  useDialogFocus(Boolean(menu), menuRef, () => setMenu(null))
  useEffect(() => {
    if (previousRequest.current !== newGroupRequest) { previousRequest.current = newGroupRequest; setDialog({ kind: 'create' }) }
  }, [newGroupRequest])
  useEffect(() => { if (moveEntry) setDialog({ kind: 'move', entry: moveEntry }) }, [moveEntry])
  useEffect(() => {
    if (!menu) return
    const outside = (event: PointerEvent) => { if (!menuRef.current?.contains(event.target as Node)) setMenu(null) }
    window.addEventListener('pointerdown', outside, true)
    return () => window.removeEventListener('pointerdown', outside, true)
  }, [menu])
  const closeDialog = () => { setDialog(null); onMoveClose() }
  const rows = (items: WorkspaceSidebarRecentEntry[]) => {
    const sections = workspaceDateSections(items)
    const showDates = library.state.groups.length === 0 && items.length >= 5 && sections.length > 1
    return sections.map((section) => <div key={section.key}>
      {showDates ? <h4 className="workspaceCollectionDate">{section.key === 'today' ? t('workspace.today') :
        section.key === 'week' ? t('workspace.lastWeek') : section.key === 'month' ? t('workspace.lastMonth') :
          new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(section.date)}</h4> : null}
      {section.entries.map((entry) => <div key={entry.id} draggable data-workspace-entry={entry.id}
        onDragStart={(event) => { event.dataTransfer.setData(dragType, collectionEntryId(entry)); event.dataTransfer.effectAllowed = 'move'; setDragging(true) }}
        onDragEnd={() => { setDropTarget(null); setDragging(false) }}>{renderItem(entry)}</div>)}
    </div>)
  }
  return <div className="workspaceCollections" data-library-ready={library.ready}>
    {library.error && !dialog ? <p className="workspaceCollectionError" role="alert">{library.error}</p> : null}
    {[...library.state.groups, null].map((group) => {
      const id = group?.id ?? 'ungrouped', items = collectionEntries(visibleEntries, library.state, group?.id ?? null)
      const count = collectionEntries(allEntries, library.state, group?.id ?? null).length
      if (searching && !items.length) return null
      if (!group && !count && !dragging) return null
      const expanded = searching || !(group ? group.collapsed : library.state.ungroupedCollapsed)
      const name = group?.name ?? t('workspace.ungrouped')
      return <section className="workspaceCollection" key={id} data-collection={group?.id ?? ''}
        data-drop-target={dropTarget === id} aria-label={name}
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes(dragType)) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; setDropTarget(id) }
        }}
        onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDropTarget(null) }}
        onDrop={(event) => {
          const entryId = event.dataTransfer.getData(dragType)
          if (!allEntries.some((entry) => collectionEntryId(entry) === entryId)) return
          event.preventDefault(); event.stopPropagation(); setDropTarget(null); setDragging(false)
          void library.change({ type: 'move', entryId, groupId: group?.id ?? null })
        }}>
        <div className="workspaceCollectionHeader">
          <button className="workspaceCollectionToggle" type="button" aria-expanded={expanded}
            onClick={() => { if (!searching) void library.change({ type: 'toggle', id: group?.id ?? null }) }}>
            <IconChevronDown size={13} stroke={1.8} data-expanded={expanded} aria-hidden="true" />
            <IconFolder size={16} stroke={1.7} aria-hidden="true" /><span>{name}</span>
          </button>
          <button className="workspaceCollectionAction" type="button" aria-haspopup="menu"
            data-focus-return-target="workspace-library-toggle" aria-label={t('workspace.groupActions', { name })}
            onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect()
              setMenu({ group, x: Math.max(8, Math.min(rect.right - 190, window.innerWidth - 198)),
                y: Math.min(rect.bottom + 4, window.innerHeight - 100) })
            }}><IconDots size={16} aria-hidden="true" /></button>
        </div>
        {expanded ? items.length ? rows(items) : dragging ? <p className="workspaceCollectionEmpty">{t('workspace.groupEmpty')}</p> : null : null}
      </section>
    })}
    {searching && !visibleEntries.length ? <p className="workspaceCollectionEmpty">{t('workspace.noMatches')}</p> : null}
    {menu ? createPortal(<div ref={menuRef} role="menu" className="workspaceCollectionMenu"
      style={{ left: menu.x, top: menu.y }} onKeyDown={(event) => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
        event.preventDefault()
        const buttons = [...event.currentTarget.querySelectorAll('button')], current = buttons.indexOf(document.activeElement as HTMLButtonElement)
        buttons[(current + (event.key === 'ArrowDown' ? 1 : buttons.length - 1)) % buttons.length]?.focus()
      }}>
      {menu.group ? <button type="button" role="menuitem" onClick={() => { if (menu.group) setDialog({ kind: 'rename', group: menu.group }); setMenu(null) }}>{t('workspace.renameGroup')}</button> : null}
      <button type="button" role="menuitem" data-destructive="true" onClick={() => { setDialog({ kind: 'remove', group: menu.group }); setMenu(null) }}>{t(menu.group ? 'workspace.removeGroup' : 'workspace.deleteGroupContents')}</button>
    </div>, document.body) : null}
    {dialog ? createPortal(<CollectionDialog key={dialog.kind + ('group' in dialog ? dialog.group?.id ?? 'ungrouped' : '')}
      entries={dialog.kind === 'remove' ? collectionEntries(allEntries, library.state, dialog.group?.id ?? null) : []}
      onDeleteEntry={onDeleteEntry} dialog={dialog} library={library} onClose={closeDialog} onNew={() => setDialog({ kind: 'create', entry: 'entry' in dialog ? dialog.entry : undefined })} />, document.body) : null}
  </div>
}

function CollectionDialog({ dialog, library, onClose, onNew, entries, onDeleteEntry }: {
  entries: WorkspaceSidebarRecentEntry[]; onDeleteEntry(entry: WorkspaceSidebarRecentEntry): Promise<void>
  dialog: GroupDialog; library: ReturnType<typeof useWorkspaceCollections>; onClose(): void; onNew(): void
}) {
  const { t } = useI18n(), ref = useRef<HTMLFormElement>(null)
  const native = ['darwin', 'win32', 'linux'].includes(useEditorHost()?.platform ?? '')
  const [name, setName] = useState(dialog.kind === 'rename' ? dialog.group.name : '')
  const [pending, setPending] = useState(false)
  const [deleteContents, setDeleteContents] = useState(dialog.kind === 'remove' && !dialog.group)
  const [error, setError] = useState<string | null>(null)
  const returnFocus = useRef(document.querySelector<HTMLElement>(dialog.kind === 'create'
    ? '[data-workspace-action="new-draft"]' : '#workspace-library-toggle'))
  useDialogFocus(true, ref, () => { if (!pending) onClose() }, returnFocus.current)
  const title = t(dialog.kind === 'create' ? 'workspace.newGroup' : dialog.kind === 'rename' ? 'workspace.renameGroup' :
    dialog.kind === 'remove' ? (dialog.group ? 'workspace.removeGroup' : 'workspace.deleteGroupContents') : 'workspace.moveToGroup')
  const move = async (groupId: string | null) => {
    if (!('entry' in dialog) || !dialog.entry) return
    setPending(true)
    if (await library.change({ type: 'move', entryId: collectionEntryId(dialog.entry), groupId })) onClose()
    setPending(false)
  }
  return <div className="workspaceNameDialogBackdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !pending) onClose() }}>
    <form ref={ref} role="dialog" aria-modal="true" aria-label={title} className="workspaceNameDialog workspaceCollectionDialog"
      onSubmit={async (event) => {
        event.preventDefault(); if (pending || dialog.kind === 'move') return
        setPending(true); setError(null)
        try {
          if (dialog.kind === 'remove' && deleteContents) {
            // Use the complete group, including collapsed and search-hidden entries; leave the active entry until last.
            for (const entry of [...entries].sort((a, b) => Number(a.isActive) - Number(b.isActive))) await onDeleteEntry(entry)
          }
          const id = dialog.kind === 'create' ? crypto.randomUUID() : dialog.group?.id
          const success = dialog.kind === 'remove' ? !id || await library.change({ type: 'remove', id }) :
            await library.change(dialog.kind === 'create' ? { type: 'create', id: id!, name,
              entryId: dialog.entry ? collectionEntryId(dialog.entry) : undefined } : { type: 'rename', id: id!, name })
          if (success) onClose()
        } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
        finally { setPending(false) }
      }}>
      <strong className="workspaceCollectionDialogTitle">{title}</strong>
      {dialog.kind === 'move' ? <>
        <p className="workspaceCollectionDialogSubtitle">{dialog.entry.title}</p>
        <div className="workspaceCollectionChoices">
          {[null, ...library.state.groups].map((group) => {
            const selected = (library.state.assignments[collectionEntryId(dialog.entry)] ?? null) === (group?.id ?? null)
            return <button key={group?.id ?? 'ungrouped'} type="button" disabled={pending}
              aria-label={t('workspace.moveToNamedGroup', { name: group?.name ?? t('workspace.ungrouped') })}
              onClick={() => void move(group?.id ?? null)}>
              <IconFolder size={17} /><span>{group?.name ?? t('workspace.ungrouped')}</span>{selected ? <IconCheck size={16} /> : null}
            </button>
          })}
          <button type="button" disabled={pending} onClick={onNew}><IconFolderPlus size={17} /><span>{t('workspace.newGroupAndMove')}</span></button>
        </div>
      </> : dialog.kind === 'remove' ? <>
        <p className="workspaceCollectionDialogSubtitle">{t(deleteContents ?
          (native ? 'workspace.trashGroupContentsHint' : 'workspace.deleteGroupContentsHint') : 'workspace.removeGroupHint')}</p>
        {dialog.group ? <label className="workspaceCollectionDeleteOption">
          <input type="checkbox" checked={deleteContents} disabled={pending}
            onChange={(event) => setDeleteContents(event.currentTarget.checked)} />
          <span>{t('workspace.deleteGroupContents')}</span>
        </label> : null}
      </> :
        <input className="workspaceNameDialogInput" data-dialog-autofocus aria-label={t('workspace.groupName')}
          value={name} maxLength={80} disabled={pending} onChange={(event) => setName(event.currentTarget.value)} />}
      {error || library.error ? <p className="workspaceCollectionError" role="alert">{error ?? library.error}</p> : null}
      <div className="workspaceNameDialogActions">
        <button className="workspaceNameDialogButton" type="button" disabled={pending} onClick={onClose}>{t('workspace.cancel')}</button>
        {dialog.kind !== 'move' ? <button className="workspaceNameDialogButton" data-primary="true" data-destructive={dialog.kind === 'remove'} type="submit"
          disabled={pending || (dialog.kind !== 'remove' && !name.trim())}>{t(dialog.kind === 'remove' ? (deleteContents ? (dialog.group ? 'workspace.deleteGroupAndContents' : 'workspace.deleteGroupContents') : 'workspace.removeGroup') : dialog.kind === 'rename' ? 'workspace.rename' : 'workspace.create')}</button> : null}
      </div>
    </form>
  </div>
}
