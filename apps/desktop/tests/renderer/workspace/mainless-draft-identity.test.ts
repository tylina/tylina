import { expect, test } from 'vitest'
import type { PersistedRecentEntry, PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { createWorkspaceMainFileOpenResult, isBrowsingWorkspaceOpenResult } from '../../../../../packages/editor/src/workspace/open-result'
import { createPersistedWorkspaceSessionFromBrowsingWorkspaceRecord } from '../../../../../packages/editor/src/workspace/persistence-model'

const rootPath = '/drafts/research', main = `${rootPath}/main.typ`
const record: PersistedWorkspaceRecord = { rootPath, mainFilePath: null, activeSourceFilePath: main,
  files: { [main]: { path: main, contents: '= Research' } }, resources: {} }
const entry: PersistedRecentEntry = { kind: 'untitled', rootPath, mainFilePath: null, label: '研究草稿', updatedAt: 1 }

test('saving a mainless Draft keeps its kind, name and single recent identity', () => {
  const session = createPersistedWorkspaceSessionFromBrowsingWorkspaceRecord({
    record, sidebarCollapsed: false, mode: 'split', now: 2, recentEntries: [entry] })
  expect(session.currentRecentEntryKind).toBe('untitled')
  expect(session.recentEntries).toHaveLength(1)
  expect(session.recentEntries[0]).toMatchObject({ ...entry, updatedAt: 2 })
})

test('choosing a Draft main preserves its existing identity and user name', () => {
  const result = createWorkspaceMainFileOpenResult({ workspace: record, filePath: main, recentEntries: [entry], now: 2 })
  expect(result.recentEntry).toEqual({ ...entry, mainFilePath: main, updatedAt: 2 })
  expect(result.workspace.files).toBe(record.files)
})

test('a Draft without a recent record still keeps its virtual workspace kind', () => {
  expect(createWorkspaceMainFileOpenResult({ workspace: record, filePath: main, now: 2 }).recentEntry)
    .toMatchObject({ kind: 'untitled', rootPath, label: 'Untitled' })
})

test('opening a mainless Draft uses browsing regardless of its saved Source selection', () => {
  expect(isBrowsingWorkspaceOpenResult({ workspace: record, recentEntry: entry })).toBe(true)
})
