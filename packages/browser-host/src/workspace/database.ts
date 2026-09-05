import type { WorkspaceAddressRecord } from '@tylina/editor-host/workspace-address'
import type { PersistedWorkspaceRecord, WorkspaceSessionSaveRequest } from '@tylina/editor-host/workspace-persistence'

export interface StoredWorkspace {
  workspace: PersistedWorkspaceRecord
  updatedAt: number
}

export interface BrowserWorkspaceDatabase {
  readAddress(rootPath: string): Promise<WorkspaceAddressRecord | null>
  findAddress(index: 'id' | 'remoteKey', value: string): Promise<WorkspaceAddressRecord | null>
  readWorkspace(rootPath: string): Promise<PersistedWorkspaceRecord | null>
  readSession(): Promise<WorkspaceSessionSaveRequest | null>
  transaction<T>(update: (store: WorkspaceTransaction) => Promise<T>): Promise<T>
  close(): void
}

export interface WorkspaceTransaction {
  readAddress(rootPath: string): Promise<WorkspaceAddressRecord | null>
  writeAddress(address: WorkspaceAddressRecord): void
  readWorkspace(rootPath: string): Promise<PersistedWorkspaceRecord | null>
  hasWorkspace(rootPath: string): Promise<boolean>
  writeWorkspace(workspace: PersistedWorkspaceRecord): void
  removeWorkspace(rootPath: string): void
  readSession(): Promise<WorkspaceSessionSaveRequest | null>
  writeSession(session: WorkspaceSessionSaveRequest): void
}

/** One transaction owns source/resource changes and their session reference. */
export async function openWorkspaceDatabase(name = 'tylina-workspaces'): Promise<BrowserWorkspaceDatabase> {
  const opening = indexedDB.open(name, 2)
  opening.onupgradeneeded = () => {
    const db = opening.result
    if (!db.objectStoreNames.contains('workspaces')) db.createObjectStore('workspaces', { keyPath: 'workspace.rootPath' })
    if (!db.objectStoreNames.contains('session')) db.createObjectStore('session')
    const addresses = db.createObjectStore('addresses', { keyPath: 'rootPath' })
    addresses.createIndex('id', 'id', { unique: true })
    addresses.createIndex('remoteKey', 'remoteKey', { unique: true })
    const cursor = opening.transaction!.objectStore('workspaces').openCursor()
    cursor.onsuccess = () => {
      const entry = cursor.result
      if (!entry) return
      addresses.put({ rootPath: entry.primaryKey, id: crypto.randomUUID() })
      entry.continue()
    }
  }
  const db = await request(opening)
  db.onversionchange = () => db.close()
  const access = (transaction: IDBTransaction): WorkspaceTransaction => ({
    async readAddress(rootPath) { return await request<WorkspaceAddressRecord | undefined>(transaction.objectStore('addresses').get(rootPath)) ?? null },
    writeAddress(address) { transaction.objectStore('addresses').put(address) },
    async hasWorkspace(rootPath) { return await request(transaction.objectStore('workspaces').count(rootPath)) > 0 },
    async readWorkspace(rootPath) {
      const record = await request<StoredWorkspace | undefined>(transaction.objectStore('workspaces').get(rootPath))
      return record?.workspace ?? null
    },
    writeWorkspace(workspace) {
      const addresses = transaction.objectStore('addresses')
      const identity = addresses.get(workspace.rootPath)
      identity.onsuccess = () => {
        if (!identity.result) addresses.put({ rootPath: workspace.rootPath, id: crypto.randomUUID() })
      }
      transaction.objectStore('workspaces').put({ workspace, updatedAt: Date.now() } satisfies StoredWorkspace)
    },
    removeWorkspace(rootPath) { transaction.objectStore('workspaces').delete(rootPath); transaction.objectStore('addresses').delete(rootPath) },
    async readSession() {
      return await request<WorkspaceSessionSaveRequest | undefined>(transaction.objectStore('session').get('current')) ?? null
    },
    writeSession(session) { transaction.objectStore('session').put(session, 'current') }
  })
  return {
    readAddress(rootPath) { return access(db.transaction('addresses')).readAddress(rootPath) },
    async findAddress(index, value) {
      return await request<WorkspaceAddressRecord | undefined>(db.transaction('addresses').objectStore('addresses').index(index).get(value)) ?? null
    },
    readWorkspace(rootPath) { return access(db.transaction('workspaces')).readWorkspace(rootPath) },
    readSession() { return access(db.transaction('session')).readSession() },
    async transaction(update) {
      const transaction = db.transaction(['workspaces', 'session', 'addresses'], 'readwrite', { durability: 'strict' })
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
