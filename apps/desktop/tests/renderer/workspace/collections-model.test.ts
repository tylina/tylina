import { describe, expect, test } from 'vitest'
import { changeWorkspaceCollections, collectionEntries, collectionEntryId, emptyWorkspaceCollections, workspaceDateSections } from '../../../../../packages/editor/src/workspace/collections-model'
import type { WorkspaceSidebarRecentEntry } from '../../../../../packages/editor/src/workspace/ui-model'

const entry = (kind: WorkspaceSidebarRecentEntry['kind'], updatedAt: number): WorkspaceSidebarRecentEntry => ({
  id: kind, kind, label: kind, title: kind, rootPath: `/workspace/${kind}`, mainFilePath: '/workspace/main.typ',
  isActive: false, updatedAt, contentSummary: null, pathSummary: '', subtitle: ''
})
describe('workspace collections', () => {
  test('groups treat drafts, files and workspaces equally and survive main-file changes', () => {
    const entries = [entry('untitled', 3), entry('workspace', 2), entry('file', 1)]
    let state = changeWorkspaceCollections(emptyWorkspaceCollections(), { type: 'create', id: 'group', name: 'Writing' })
    for (const item of entries) state = changeWorkspaceCollections(state, { type: 'move', groupId: 'group', entryId: collectionEntryId(item) })
    const changed = entries.map((item) => ({ ...item, id: item.id + ':new-main', mainFilePath: '/workspace/other.typ' }))
    expect(collectionEntries(changed, state, 'group')).toEqual(changed)
    const removed = changeWorkspaceCollections(state, { type: 'remove', id: 'group' })
    expect(collectionEntries(changed, removed, null)).toEqual(changed)
    expect(entries[0].mainFilePath).toBe('/workspace/main.typ')
  })
  test('a confirmed native rename transfers only the renamed entry membership', () => {
    const before = entry('file', 1), after = { ...before, rootPath: '/workspace/Renamed.typ' }
    let state = changeWorkspaceCollections(emptyWorkspaceCollections(), { type: 'create', id: 'group', name: 'Writing', entryId: collectionEntryId(before) })
    state = changeWorkspaceCollections(state, { type: 'remap', from: collectionEntryId(before), to: collectionEntryId(after) })
    expect(collectionEntries([before, after], state, 'group')).toEqual([after])
    expect(collectionEntries([before, after], state, null)).toEqual([before])
  })
  test('calendar boundaries group recent dates without changing the original list', () => {
    const now = new Date(2026, 8, 7, 12)
    const entries = [entry('file', new Date(2025, 2, 1).getTime()), entry('untitled', now.getTime()),
      entry('workspace', new Date(2026, 8, 2).getTime())]
    expect(workspaceDateSections(entries, now).map((section) => section.key)).toEqual(['today', 'week', '2025-2'])
    expect(entries[0].kind).toBe('file')
  })
})
