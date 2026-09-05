import { openWorkspaceDatabase } from '../../../../../packages/browser-host/src/workspace/database'
import { BrowserWorkspaceStore } from '../../../../../packages/browser-host/src/workspace/store'
import { createBrowserLifecycle } from '../../../../../packages/browser-host/src/lifecycle'
import { createBrowserGit } from '../../../../../packages/browser-host/src/git'
import { gitObject, initializeGit } from '../../../../../packages/repository/src/github'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'

function check(value: unknown, message: string): asserts value { if (!value) throw new Error(message) }
export async function verifyGitStorage() {
  const name = `tylina-git-storage-${crypto.randomUUID()}`, root = '/drafts/git'
  const source = '\ufeffOriginal\r\n'
  const workspace: PersistedWorkspaceRecord = { rootPath: root, rootAccess: 'memory', mainFilePath: `${root}/main.typ`,
    activeSourceFilePath: `${root}/main.typ`, files: { [`${root}/main.typ`]: { path: `${root}/main.typ`, contents: source } }, resources: {} }
  // Upgrade v2 without regenerating the existing public local-workspace identity.
  const legacy = await new Promise<IDBDatabase>((resolve, reject) => {
    const opening = indexedDB.open(name, 2)
    opening.onupgradeneeded = () => {
      const db = opening.result
      db.createObjectStore('workspaces', { keyPath: 'workspace.rootPath' }); db.createObjectStore('session')
      const addresses = db.createObjectStore('addresses', { keyPath: 'rootPath' })
      addresses.createIndex('id', 'id', { unique: true }); addresses.createIndex('remoteKey', 'remoteKey', { unique: true })
    }
    opening.onsuccess = () => resolve(opening.result); opening.onerror = () => reject(opening.error)
  })
  await new Promise<void>((resolve, reject) => {
    const tx = legacy.transaction(['workspaces', 'addresses'], 'readwrite')
    tx.objectStore('workspaces').put({ workspace, updatedAt: 1 })
    tx.objectStore('addresses').put({ rootPath: root, id: 'stable-local-id' })
    tx.oncomplete = () => resolve(); tx.onabort = () => reject(tx.error)
  })
  legacy.close()
  const db = await openWorkspaceDatabase(name), secondDb = await openWorkspaceDatabase(name)
  const store = new BrowserWorkspaceStore(db, name), secondStore = new BrowserWorkspaceStore(secondDb, name)
  const lifecycle = createBrowserLifecycle((error) => { throw error }), secondLifecycle = createBrowserLifecycle((error) => { throw error })
  lifecycle.api.updateWorkspaceState!(workspace); secondLifecycle.api.updateWorkspaceState!(workspace)
  lifecycle.api.onSave!(async () => true); secondLifecycle.api.onSave!(async () => true)
  const first = createBrowserGit(store, lifecycle, name), second = createBrowserGit(secondStore, secondLifecycle, name)
  try {
    check((await db.readAddress(root))?.id === 'stable-local-id', 'Migration changed a shared local URL')
    check((await db.readWorkspace(root))?.files[`${root}/main.typ`].contents === source, 'Migration changed source bytes')
    const object = await gitObject('blob', new TextEncoder().encode('aborted'))
    try {
      await db.transaction(async (tx) => { tx.writeGit(initializeGit(root, null)); tx.writeGitObject(root, object); throw new Error('Abort publication') })
    } catch { /* Expected. */ }
    check(await db.readGit(root) === null && await db.readGitObject(root, object.oid) === null, 'Aborted Git state leaked objects')
    await first.api.initialize(root)
    const before = await first.api.status(root)
    await first.api.stage({ rootPath: root, revision: before.revision, changes: before.unstaged })
    let conflict = false
    try { await second.api.stage({ rootPath: root, revision: before.revision, changes: before.unstaged }) } catch { conflict = true }
    check(conflict, 'A stale tab replaced the index')
    const staged = await first.api.status(root)
    const request = { rootPath: root, revision: staged.revision, message: 'Named version', author: { name: 'Author', email: 'author@example.com' } }
    const results = await Promise.allSettled([first.api.commit(request), second.api.commit(request)])
    check(results.filter((result) => result.status === 'fulfilled').length === 1, 'Concurrent tabs both replaced HEAD')
    const state = await db.readGit(root)
    check(state?.commits.length === 1, 'Concurrent commit was lost')
    check((await db.readWorkspace(root))?.files[`${root}/main.typ`].contents === source, 'Git metadata rewrote canonical input')
    const blob = state.head.files[0].sha
    check(await db.readGitObject(root, blob), 'Staging did not persist the exact blob')
    await db.transaction(async (tx) => { tx.writeGitObject('/drafts/another', object); tx.removeWorkspace(root) })
    check(await db.readGit(root) === null && await db.readGitObject(root, blob) === null, 'Deleting a workspace leaked its Git objects')
    check(await db.readGitObject('/drafts/another', object.oid), 'Deleting one workspace removed another workspace object')
    return { migrated: true, atomic: true, concurrent: true, canonical: true, deleted: true }
  } finally { first.dispose(); second.dispose(); lifecycle.dispose(); secondLifecycle.dispose(); store.dispose(); secondStore.dispose(); indexedDB.deleteDatabase(name) }
}
