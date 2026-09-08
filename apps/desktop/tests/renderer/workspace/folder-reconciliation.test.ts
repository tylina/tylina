import { expect, test } from 'vitest'
import { reconcileWorkspaceFolderSnapshot } from '../../../../../packages/editor/src/workspace/persistence-model'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'

function record(folders: string[]): PersistedWorkspaceRecord {
  return { rootPath: '/workspace', mainFilePath: null, activeSourceFilePath: null, files: {}, resources: {}, folders }
}
test('a watcher echo cannot resurrect a directory undone before autosave', () => {
  const before = record(['/workspace/empty'])
  expect(reconcileWorkspaceFolderSnapshot({ current: record([]), previousDisk: before, nextDisk: before }).folders).toEqual([])
})
test('local directory creation and unrelated external directory edits survive reconciliation together', () => {
  const previousDisk = record(['/workspace/removed'])
  const current = record(['/workspace/removed', '/workspace/local'])
  const nextDisk = record(['/workspace/external'])
  expect(new Set(reconcileWorkspaceFolderSnapshot({ current, previousDisk, nextDisk }).folders))
    .toEqual(new Set(['/workspace/local', '/workspace/external']))
})
