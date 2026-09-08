import { expect, test, vi } from 'vitest'
import { BrowserWorkspaceStore } from '../../../../packages/browser-host/src/workspace/store'
import type { BrowserWorkspaceDatabase } from '../../../../packages/browser-host/src/workspace/database'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'

const workspace = (rootPath: string): PersistedWorkspaceRecord => ({ rootPath, rootAccess: 'memory',
  mainFilePath: null, activeSourceFilePath: null, files: {}, resources: {
    [`${rootPath}/asset.bin`]: { path: `${rootPath}/asset.bin`, kind: 'other', contentsBase64: 'AA==' }
  } })
// Inspect strong references at the owning boundary rather than relying on nondeterministic GC.
const retained = (store: BrowserWorkspaceStore) => Reflect.get(store, 'baselines') as Map<string, PersistedWorkspaceRecord>

test('read-only browsing bounds retained snapshots and refreshes the most recent entry', async () => {
  const close = vi.fn()
  const database = { readWorkspace: async (root: string) => workspace(root), close } as unknown as BrowserWorkspaceDatabase
  const store = new BrowserWorkspaceStore(database, `retention-${crypto.randomUUID()}`)
  try {
    for (let index = 0; index < 20; index++) await store.read(`/drafts/${index}`)
    expect([...retained(store).keys()]).toEqual(['/drafts/18', '/drafts/19'])
    await store.read('/drafts/18')
    await store.read('/drafts/20')
    expect([...retained(store).keys()]).toEqual(['/drafts/18', '/drafts/20'])
  } finally { store.dispose() }
  expect(retained(store).size).toBe(0)
  expect(close).toHaveBeenCalledOnce()
})

test('session restoration uses the same retention boundary', async () => {
  let current = '/drafts/first'
  const database = {
    readWorkspace: async (root: string) => workspace(root),
    readSession: async () => ({ currentWorkspace: { workspaceRootPath: current, entry: { kind: 'untitled' } }, recentEntries: [] }),
    transaction: async (update: (database: unknown) => unknown) => update(database), close() {}
  } as unknown as BrowserWorkspaceDatabase
  const store = new BrowserWorkspaceStore(database, `restore-${crypto.randomUUID()}`)
  try {
    for (const name of ['first', 'second', 'third']) { current = `/drafts/${name}`; await store.loadSession() }
    expect([...retained(store).keys()]).toEqual(['/drafts/second', '/drafts/third'])
  } finally { store.dispose() }
  expect(retained(store).size).toBe(0)
})
