import { openWorkspaceDatabase } from '../../../../../packages/browser-host/src/workspace/database'
import { createPersistedDraftWorkspaceRootPath } from '@tylina/editor-host/virtual-workspace-path'
import { createWorkspacePathChild } from '@tylina/editor-host/workspace-path'
import { createWorkspaceCollectionsStorage } from '../../../../../packages/editor/src/workspace/collections-storage'

export async function seedLibrary() {
  const db = await openWorkspaceDatabase()
  try {
    await db.transaction(async (store) => {
      const session = await store.readSession()
      if (!session) throw new Error('No workspace session to seed')
      const titles = ['论文 · 研究笔记', '季度报告', 'Touying slides', '概率论笔记', 'Reading list', 'Meeting notes']
      for (const [index, label] of titles.entries()) {
        const rootPath = createPersistedDraftWorkspaceRootPath(crypto.randomUUID())
        const mainFilePath = createWorkspacePathChild({ rootPath, relativePath: 'main.typ' })
        store.writeWorkspace({ rootPath, mainFilePath, activeSourceFilePath: mainFilePath, rootAccess: 'memory',
          files: { [mainFilePath]: { path: mainFilePath, contents: `= ${label}\n\nNotes kept in the original workspace.` } }, resources: {} })
        session.recentEntries.push({ kind: 'untitled', rootPath, mainFilePath, label,
          contentSummary: ['整理方法与实验记录', 'Highlights and next steps', 'Presentation ideas', '随机变量与条件概率', 'Papers to read this month', 'Decisions and follow-ups'][index],
          updatedAt: Date.now() - [0, 2, 5, 14, 40, 120][index] * 86400_000 })
      }
      store.writeSession(session)
    })
  } finally { db.close() }
}

export async function verifyCollectionTransactions() {
  const name = `collection-test-${crypto.randomUUID()}`
  const first = createWorkspaceCollectionsStorage(name), second = createWorkspaceCollectionsStorage(name)
  try {
    await Promise.all([first.change({ type: 'create', id: 'one', name: 'Writing', entryId: 'draft' }),
      second.change({ type: 'create', id: 'two', name: 'Research', entryId: 'workspace' })])
    const created = await first.read()
    const duplicate = await first.change({ type: 'rename', id: 'two', name: 'writing' }).then(() => false, () => true)
    const afterFailure = await second.read()
    await first.change({ type: 'toggle', id: 'two' })
    await second.change({ type: 'move', entryId: 'draft', groupId: 'two' })
    const moved = await first.read()
    await second.change({ type: 'remove', id: 'two' })
    return { created, duplicate, afterFailure, moved, removed: await first.read() }
  } finally { first.close(); second.close() }
}

export async function seedDeletionLibrary() {
  await seedLibrary()
  const db = await openWorkspaceDatabase(), groups = createWorkspaceCollectionsStorage()
  try {
    const entries = await db.transaction(async (store) => {
      const session = (await store.readSession())!
      // Include an imported workspace as well as the active draft.
      session.recentEntries[1].kind = 'workspace'
      store.writeSession(session)
      return session.recentEntries
    })
    await groups.change({ type: 'create', id: 'delete-group', name: 'Disposable' })
    for (const entry of entries.slice(0, 2)) await groups.change({ type: 'move',
      entryId: JSON.stringify([entry.kind, entry.rootPath]), groupId: 'delete-group' })
    return entries.map((entry) => entry.rootPath)
  } finally { db.close(); groups.close() }
}
export async function workspaceExists(root: string) {
  const db = await openWorkspaceDatabase()
  try { return Boolean(await db.readWorkspace(root)) } finally { db.close() }
}
