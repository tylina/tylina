import type { PersistedWorkspaceRecord, WorkspaceSessionSaveRequest } from '@tylina/editor-host/workspace-persistence'

export interface StoredWorkspace {
  workspace: PersistedWorkspaceRecord
  updatedAt: number
}

export interface BrowserWorkspaceDatabase {
  readWorkspace(rootPath: string): Promise<PersistedWorkspaceRecord | null>
  readSession(): Promise<WorkspaceSessionSaveRequest | null>
  transaction<T>(update: (store: WorkspaceTransaction) => Promise<T>): Promise<T>
  close(): void
}

export interface WorkspaceTransaction {
  readWorkspace(rootPath: string): Promise<PersistedWorkspaceRecord | null>
  hasWorkspace(rootPath: string): Promise<boolean>
  writeWorkspace(workspace: PersistedWorkspaceRecord): void
  removeWorkspace(rootPath: string): void
  readSession(): Promise<WorkspaceSessionSaveRequest | null>
  writeSession(session: WorkspaceSessionSaveRequest): void
}

/** One transaction owns source/resource changes and their session reference. */
export async function openWorkspaceDatabase(name = 'tylina-workspaces'): Promise<BrowserWorkspaceDatabase> {
  const opening = indexedDB.open(name, 1)
  opening.onupgradeneeded = () => {
    const db = opening.result
    db.createObjectStore('workspaces', { keyPath: 'workspace.rootPath' })
    db.createObjectStore('session')
  }
  const db = await request(opening)
  db.onversionchange = () => db.close()
  const access = (transaction: IDBTransaction): WorkspaceTransaction => ({
    async hasWorkspace(rootPath) { return await request(transaction.objectStore('workspaces').count(rootPath)) > 0 },
    async readWorkspace(rootPath) {
      const record = await request<StoredWorkspace | undefined>(transaction.objectStore('workspaces').get(rootPath))
      return record?.workspace ?? null
    },
    writeWorkspace(workspace) {
      transaction.objectStore('workspaces').put({ workspace, updatedAt: Date.now() } satisfies StoredWorkspace)
    },
    removeWorkspace(rootPath) { transaction.objectStore('workspaces').delete(rootPath) },
    async readSession() {
      return await request<WorkspaceSessionSaveRequest | undefined>(transaction.objectStore('session').get('current')) ?? null
    },
    writeSession(session) { transaction.objectStore('session').put(session, 'current') }
  })
  return {
    readWorkspace(rootPath) { return access(db.transaction('workspaces')).readWorkspace(rootPath) },
    readSession() { return access(db.transaction('session')).readSession() },
    async transaction(update) {
      const transaction = db.transaction(['workspaces', 'session'], 'readwrite', { durability: 'strict' })
      const done = new Promise<void>((resolve, reject) => {
        transaction.oncomplete = () => resolve()
        transaction.onabort = () => reject(transaction.error ?? new Error('Workspace save was cancelled'))
        transaction.onerror = () => reject(transaction.error ?? new Error('Workspace save failed'))
      })
      try {
        const result = await update(access(transaction))
        await done
        return result
      } catch (error) {
        try { transaction.abort() } catch { /* The transaction may already have aborted. */ }
        await done.catch(() => undefined)
        throw error
      }
    },
    close() { db.close() }
  }
}

function request<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Browser document storage is unavailable'))
  })
}
