import type { GitObject, GitRepositoryState } from '@tylina/repository'
import type { WorkspaceAddressRecord } from '@tylina/editor-host/workspace-address'
import type { PersistedWorkspaceRecord, WorkspaceSessionSaveRequest } from '@tylina/editor-host/workspace-persistence'

export interface StoredWorkspace {
  workspace: PersistedWorkspaceRecord
  updatedAt: number
}

export interface GitTransaction {
  readGit(rootPath: string): Promise<GitRepositoryState | null>
  writeGit(state: GitRepositoryState): void
  readGitObject(rootPath: string, oid: string): Promise<GitObject | null>
  writeGitObject(rootPath: string, object: GitObject): void
}

export interface BrowserWorkspaceDatabase {
  readGit(rootPath: string): Promise<GitRepositoryState | null>
  readGitObject(rootPath: string, oid: string): Promise<GitObject | null>
  readAddress(rootPath: string): Promise<WorkspaceAddressRecord | null>
  findAddress(index: 'id' | 'remoteKey', value: string): Promise<WorkspaceAddressRecord | null>
  readWorkspace(rootPath: string): Promise<PersistedWorkspaceRecord | null>
  readSession(): Promise<WorkspaceSessionSaveRequest | null>
  transaction<T>(update: (store: WorkspaceTransaction) => Promise<T>): Promise<T>
  close(): void
}

export interface WorkspaceTransaction extends GitTransaction {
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
  const opening = indexedDB.open(name, 4)
  opening.onupgradeneeded = (event) => {
    const db = opening.result
    if (!db.objectStoreNames.contains('workspaces')) db.createObjectStore('workspaces', { keyPath: 'workspace.rootPath' })
    if (!db.objectStoreNames.contains('session')) db.createObjectStore('session')
    if (!db.objectStoreNames.contains('git')) db.createObjectStore('git', { keyPath: 'rootPath' })
    if (!db.objectStoreNames.contains('gitObjects')) db.createObjectStore('gitObjects', { keyPath: ['rootPath', 'oid'] })
    if (event.oldVersion < 4) {
      const cursor = opening.transaction!.objectStore('git').openCursor()
      cursor.onsuccess = () => {
        const entry = cursor.result
        if (!entry) return
        const state = entry.value as GitRepositoryState
        let parentTree = state.remote?.tree ?? '4b825dc642cb6eb9a060e54bf8d69288fbee4904'
        const commits = state.commits.map((commit) => {
          const next = { ...commit, parentTree }
          parentTree = commit.tree
          return next
        })
        entry.update({ ...state, commits })
        entry.continue()
      }
    }
    if (!db.objectStoreNames.contains('addresses')) {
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
  }
  const db = await request(opening)
  db.onversionchange = () => db.close()
  const access = (transaction: IDBTransaction): WorkspaceTransaction => ({
    async readGit(rootPath) { return await request<GitRepositoryState | undefined>(transaction.objectStore('git').get(rootPath)) ?? null },
    writeGit(state) { transaction.objectStore('git').put(state) },
    async readGitObject(rootPath, oid) {
      const stored = await request<(GitObject & { rootPath: string }) | undefined>(transaction.objectStore('gitObjects').get([rootPath, oid]))
      return stored ? { oid: stored.oid, type: stored.type, bytes: stored.bytes } : null
    },
    writeGitObject(rootPath, object) { transaction.objectStore('gitObjects').put({ ...object, rootPath }) },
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
    removeWorkspace(rootPath) {
      transaction.objectStore('workspaces').delete(rootPath)
      transaction.objectStore('addresses').delete(rootPath)
      transaction.objectStore('git').delete(rootPath)
      transaction.objectStore('gitObjects').delete(IDBKeyRange.bound([rootPath], [rootPath, []]))
    },
    async readSession() {
      return await request<WorkspaceSessionSaveRequest | undefined>(transaction.objectStore('session').get('current')) ?? null
    },
    writeSession(session) { transaction.objectStore('session').put(session, 'current') }
  })
  return {
    readGit(rootPath) { return access(db.transaction('git')).readGit(rootPath) },
    readGitObject(rootPath, oid) { return access(db.transaction('gitObjects')).readGitObject(rootPath, oid) },
    readAddress(rootPath) { return access(db.transaction('addresses')).readAddress(rootPath) },
    async findAddress(index, value) {
      return await request<WorkspaceAddressRecord | undefined>(db.transaction('addresses').objectStore('addresses').index(index).get(value)) ?? null
    },
    readWorkspace(rootPath) { return access(db.transaction('workspaces')).readWorkspace(rootPath) },
    readSession() { return access(db.transaction('session')).readSession() },
    async transaction(update) {
      const transaction = db.transaction(['workspaces', 'session', 'addresses', 'git', 'gitObjects'], 'readwrite', { durability: 'strict' })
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
