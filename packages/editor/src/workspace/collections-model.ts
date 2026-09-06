import type { WorkspaceSidebarRecentEntry } from './ui-model'

export interface WorkspaceCollection { id: string; name: string; collapsed: boolean }
export interface WorkspaceCollections {
  revision: number
  groups: WorkspaceCollection[]
  assignments: Record<string, string>
  ungroupedCollapsed: boolean
}
export type CollectionChange =
  | { type: 'create'; id: string; name: string; entryId?: string }
  | { type: 'rename'; id: string; name: string }
  | { type: 'remove'; id: string }
  | { type: 'toggle'; id: string | null }
  | { type: 'move'; entryId: string; groupId: string | null }
  | { type: 'remap'; from: string; to: string }
export const emptyWorkspaceCollections = (): WorkspaceCollections => ({ revision: 0, groups: [], assignments: {}, ungroupedCollapsed: false })

export const collectionEntryId = (entry: Pick<WorkspaceSidebarRecentEntry, 'kind' | 'rootPath'>) => JSON.stringify([entry.kind, entry.rootPath])

export function changeWorkspaceCollections(current: WorkspaceCollections, change: CollectionChange): WorkspaceCollections {
  const next = structuredClone(current)
  if (change.type === 'remap') {
    const groupId = next.assignments[change.from]
    if (!groupId || change.from === change.to) return next
    delete next.assignments[change.from]; next.assignments[change.to] = groupId
  } else if (change.type === 'toggle' && change.id === null) next.ungroupedCollapsed = !next.ungroupedCollapsed
  else if (change.type === 'move') {
    if (change.groupId && !next.groups.some((group) => group.id === change.groupId)) throw new Error('This group no longer exists.')
    if (change.groupId) next.assignments[change.entryId] = change.groupId
    else delete next.assignments[change.entryId]
    // Make the destination visible immediately, including when it was collapsed.
    const group = next.groups.find((group) => group.id === change.groupId)
    if (group) group.collapsed = false
    else next.ungroupedCollapsed = false
  } else if (change.type === 'create' || change.type === 'rename') {
    const name = change.name.trim()
    if (!name || name.length > 80) throw new Error('Use a group name between 1 and 80 characters.')
    if (next.groups.some((group) => group.id !== change.id && group.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
      throw new Error('A group with this name already exists.')
    }
    if (change.type === 'create') {
      if (next.groups.length >= 100 || next.groups.some((group) => group.id === change.id)) throw new Error('Cannot create another group.')
      next.groups.push({ id: change.id, name, collapsed: false })
      if (change.entryId) next.assignments[change.entryId] = change.id
    } else {
      const group = next.groups.find((group) => group.id === change.id)
      if (!group) throw new Error('This group no longer exists.')
      group.name = name
    }
  } else {
    const group = next.groups.find((group) => group.id === change.id)
    if (!group) throw new Error('This group no longer exists.')
    if (change.type === 'toggle') group.collapsed = !group.collapsed
    else {
      next.groups = next.groups.filter((group) => group.id !== change.id)
      next.assignments = Object.fromEntries(Object.entries(next.assignments).filter(([, id]) => id !== change.id))
      next.ungroupedCollapsed = false
    }
  }
  if (Object.keys(next.assignments).length > 5000) throw new Error('The workspace library reached its grouping limit.')
  next.revision++
  return next
}

export function readWorkspaceCollections(value: unknown): WorkspaceCollections {
  if (value === undefined) return emptyWorkspaceCollections()
  const state = value as WorkspaceCollections | null
  if (!state || !Number.isSafeInteger(state.revision) || state.revision < 0 || !Array.isArray(state.groups) ||
    state.groups.length > 100 || typeof state.ungroupedCollapsed !== 'boolean' || !state.assignments || typeof state.assignments !== 'object' || Array.isArray(state.assignments) ||
    state.groups.some((group) => !group || typeof group.id !== 'string' || !group.id || group.id.length > 128 ||
      typeof group.name !== 'string' || !group.name.trim() || group.name.length > 80 || typeof group.collapsed !== 'boolean') ||
    new Set(state.groups.map((group) => group.id)).size !== state.groups.length ||
    Object.entries(state.assignments).length > 5000 || Object.entries(state.assignments).some(([key, id]) =>
      key.length > 16384 || typeof id !== 'string' || !state.groups.some((group) => group.id === id))) {
    throw new Error('The workspace groups could not be read.')
  }
  return state
}

export function collectionEntries(entries: WorkspaceSidebarRecentEntry[], state: WorkspaceCollections, groupId: string | null) {
  return entries.filter((entry) => (state.assignments[collectionEntryId(entry)] ?? null) === groupId)
    .sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id))
}

export function workspaceDateSections(entries: WorkspaceSidebarRecentEntry[], now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const week = new Date(today); week.setDate(week.getDate() - 7)
  const month = new Date(today); month.setDate(month.getDate() - 30)
  const sections = new Map<string, { date: Date; entries: WorkspaceSidebarRecentEntry[] }>()
  for (const entry of [...entries].sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id))) {
    const date = new Date(entry.updatedAt)
    const key = date >= today ? 'today' : date >= week ? 'week' : date >= month ? 'month' : `${date.getFullYear()}-${date.getMonth()}`
    const section = sections.get(key) ?? { date, entries: [] }
    section.entries.push(entry); sections.set(key, section)
  }
  return [...sections].map(([key, value]) => ({ key, ...value }))
}
