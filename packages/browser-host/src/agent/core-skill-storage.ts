import type {
  CoreSkillCollectionDescriptor
} from '@tylina/agent-tools/core-skill-collection'
import type {
  PreparedCoreSkillCollection
} from '@tylina/agent-tools/core-skill-archive'
import { openBrowserDatabase } from '../storage/open-database'

const COLLECTION_STORE = 'collections'
const RESOURCE_STORE = 'resources'
const STATE_STORE = 'state'
const VERSION_INDEX = 'version'
const ACTIVE_KEY = 'active'

interface CollectionRecord extends CoreSkillCollectionDescriptor {}
interface ResourceRecord {
  key: string
  version: string
  path: string
  bytes: Uint8Array<ArrayBuffer>
}
interface ActiveRecord {
  key: typeof ACTIVE_KEY
  version: string
}

export interface BrowserCoreSkillCollectionStorage {
  loadActive(): Promise<CoreSkillCollectionDescriptor | null>
  has(version: string, paths: string[]): Promise<boolean>
  read(version: string, path: string, limit: number): Promise<Uint8Array<ArrayBuffer>>
  install(collection: PreparedCoreSkillCollection): Promise<void>
  dispose(): void
}

export function createBrowserCoreSkillCollectionStorage(
  name: string
): BrowserCoreSkillCollectionStorage {
  let database: Promise<IDBDatabase> | null = null
  let disposed = false
  const lifetime = new AbortController()
  const open = (): Promise<IDBDatabase> => {
    if (disposed) return Promise.reject(new Error('Core Skill collection storage is closed'))
    if (database) return database
    const attempt = openBrowserDatabase(name, 1, {
      signal: lifetime.signal,
      upgrade(db) {
        if (!db.objectStoreNames.contains(COLLECTION_STORE)) {
          db.createObjectStore(COLLECTION_STORE, { keyPath: 'version' })
        }
        if (!db.objectStoreNames.contains(RESOURCE_STORE)) {
          const resources = db.createObjectStore(RESOURCE_STORE, { keyPath: 'key' })
          resources.createIndex(VERSION_INDEX, 'version')
        }
        if (!db.objectStoreNames.contains(STATE_STORE)) {
          db.createObjectStore(STATE_STORE, { keyPath: 'key' })
        }
      },
      onVersionChange() {
        if (database === attempt) database = null
      }
    })
    database = attempt
    void attempt.catch(() => {
      if (database === attempt) database = null
    })
    return attempt
  }

  return {
    async loadActive() {
      const transaction = (await open()).transaction([STATE_STORE, COLLECTION_STORE])
      const active = await request<unknown>(
        transaction.objectStore(STATE_STORE).get(ACTIVE_KEY)
      )
      if (!isRecord(active) || active.key !== ACTIVE_KEY ||
        typeof active.version !== 'string') return null
      const collection = await request<unknown>(
        transaction.objectStore(COLLECTION_STORE).get(active.version)
      )
      return parseCollectionRecord(collection)
    },

    async read(version, path, limit) {
      const value = await request<unknown>(
        (await open()).transaction(RESOURCE_STORE)
          .objectStore(RESOURCE_STORE).get(resourceKey(version, path))
      )
      if (!isRecord(value) || value.key !== resourceKey(version, path) ||
        value.version !== version || value.path !== path ||
        !(value.bytes instanceof Uint8Array) || value.bytes.byteLength > limit) {
        throw new Error('Core Skill collection resource is unavailable')
      }
      return new Uint8Array(value.bytes)
    },

    async has(version, paths) {
      const resources = (await open()).transaction(RESOURCE_STORE)
        .objectStore(RESOURCE_STORE)
      const keys = await Promise.all(paths.map((path) =>
        request(resources.getKey(resourceKey(version, path)))
      ))
      return keys.every((key) => key !== undefined)
    },

    async install(collection) {
      const db = await open()
      const transaction = db.transaction(
        [COLLECTION_STORE, RESOURCE_STORE, STATE_STORE],
        'readwrite',
        { durability: 'strict' }
      )
      const resources = transaction.objectStore(RESOURCE_STORE)
      const existingKeys = await request<IDBValidKey[]>(
        resources.index(VERSION_INDEX).getAllKeys(collection.descriptor.version)
      )
      for (const key of existingKeys) resources.delete(key)
      for (const file of collection.files) {
        resources.put({
          key: resourceKey(collection.descriptor.version, file.path),
          version: collection.descriptor.version,
          path: file.path,
          bytes: file.bytes
        } satisfies ResourceRecord)
      }
      transaction.objectStore(COLLECTION_STORE).put({
        ...collection.descriptor
      } satisfies CollectionRecord)
      transaction.objectStore(STATE_STORE).put({
        key: ACTIVE_KEY,
        version: collection.descriptor.version
      } satisfies ActiveRecord)
      await completion(transaction)
    },

    dispose() {
      disposed = true
      lifetime.abort()
      void database?.then((value) => value.close()).catch(() => undefined)
      database = null
    }
  }
}

function parseCollectionRecord(value: unknown): CoreSkillCollectionDescriptor {
  if (!isRecord(value) || typeof value.version !== 'string' ||
    typeof value.minimumTylinaVersion !== 'string') {
    throw new Error('Stored core Skill collection metadata is invalid')
  }
  return {
    version: value.version,
    minimumTylinaVersion: value.minimumTylinaVersion
  }
}

function resourceKey(version: string, path: string): string {
  return `${version}\u0000${path}`
}

function request<T>(value: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    value.onsuccess = () => resolve(value.result)
    value.onerror = () => reject(
      value.error ?? new Error('Core Skill collection storage is unavailable')
    )
  })
}

function completion(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(
      transaction.error ?? new Error('Core Skill collection update was cancelled')
    )
    transaction.onerror = () => undefined
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
