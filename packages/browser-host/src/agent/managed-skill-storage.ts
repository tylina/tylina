import {
  createManagedSkillKey,
  type ManagedSkillDescriptor,
  type ManagedSkillIdentity
} from '@tylina/editor-host/managed-skills'
import type {
  ManagedSkillStorage,
  StoredManagedSkill
} from '@tylina/agent-tools/managed-skills'
import {
  assertManagedSkillInstallCapacity,
  managedSkillDescriptorsEqual,
  parseStoredManagedSkillDescriptor,
  verifyStoredManagedSkill
} from '@tylina/agent-tools/managed-skills'
import { openBrowserDatabase } from '../storage/open-database'

const DESCRIPTOR_STORE = 'skillDescriptors'
const ARCHIVE_STORE = 'skillArchives'
const SCOPE_INDEX = 'scope'
const WORKSPACE_INDEX = 'workspaceRootPath'

interface BrowserManagedSkillDescriptorRecord {
  key: string
  descriptor: ManagedSkillDescriptor
}

interface BrowserManagedSkillArchiveRecord {
  key: string
  revision: string
  archiveBytes: Uint8Array<ArrayBuffer>
}

/** Installed Skills are application state and never enter workspace ZIPs or Git. */
export function createBrowserManagedSkillStorage(name: string): ManagedSkillStorage & {
  dispose(): void
} {
  let database: Promise<IDBDatabase> | null = null
  let disposed = false
  const lifetime = new AbortController()
  const open = (): Promise<IDBDatabase> => {
    if (disposed) return Promise.reject(new Error('Managed Skill storage is closed'))
    if (database) return database
    const attempt = openBrowserDatabase(name, 2, {
      signal: lifetime.signal,
      upgrade(db, transaction) {
        const descriptors = db.objectStoreNames.contains(DESCRIPTOR_STORE)
          ? transaction.objectStore(DESCRIPTOR_STORE)
          : db.createObjectStore(DESCRIPTOR_STORE, { keyPath: 'key' })
        if (!descriptors.indexNames.contains(SCOPE_INDEX)) {
          descriptors.createIndex(SCOPE_INDEX, 'descriptor.scope')
        }
        if (!descriptors.indexNames.contains(WORKSPACE_INDEX)) {
          descriptors.createIndex(WORKSPACE_INDEX, 'descriptor.workspaceRootPath')
        }
        if (!db.objectStoreNames.contains(ARCHIVE_STORE)) {
          db.createObjectStore(ARCHIVE_STORE, { keyPath: 'key' })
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
    async list(workspaceRootPath) {
      const store = (await open()).transaction(DESCRIPTOR_STORE).objectStore(DESCRIPTOR_STORE)
      const [userValues, workspaceValues] = await Promise.all([
        request<unknown[]>(store.index(SCOPE_INDEX).getAll('user')),
        request<unknown[]>(store.index(WORKSPACE_INDEX).getAll(workspaceRootPath))
      ])
      return [...userValues, ...workspaceValues]
        .map((value) => parseBrowserDescriptorRecord(value).descriptor)
    },

    async get(identity) {
      const value = await request<unknown>(
        (await open()).transaction(DESCRIPTOR_STORE).objectStore(DESCRIPTOR_STORE).get(
          createManagedSkillKey(identity)
        )
      )
      if (value === undefined) return null
      return parseBrowserDescriptorRecord(value).descriptor
    },

    async load(identity) {
      const key = createManagedSkillKey(identity)
      const transaction = (await open()).transaction([DESCRIPTOR_STORE, ARCHIVE_STORE])
      const [descriptorValue, archiveValue] = await Promise.all([
        request<unknown>(transaction.objectStore(DESCRIPTOR_STORE).get(key)),
        request<unknown>(transaction.objectStore(ARCHIVE_STORE).get(key))
      ])
      if (descriptorValue === undefined) return null
      const descriptor = parseBrowserDescriptorRecord(descriptorValue).descriptor
      const archive = parseBrowserArchiveRecord(archiveValue, key, descriptor.revision)
      return verifyStoredManagedSkill({
        descriptor,
        archiveBytes: archive.archiveBytes
      })
    },

    async put(skill, expected) {
      const descriptor = parseStoredManagedSkillDescriptor(skill.descriptor)
      const transaction = (await open()).transaction(
        [DESCRIPTOR_STORE, ARCHIVE_STORE],
        'readwrite',
        {
        durability: 'strict'
        }
      )
      const key = createManagedSkillKey(descriptor)
      const descriptorStore = transaction.objectStore(DESCRIPTOR_STORE)
      const currentValue = await request<unknown>(
        descriptorStore.get(key)
      )
      const current = currentValue === undefined
        ? null
        : parseBrowserDescriptorRecord(currentValue).descriptor
      if (!managedSkillDescriptorsEqual(current, expected)) {
        transaction.abort()
        throw new Error('The installed Skill changed after this review; review it again')
      }
      if (current === null) {
        const installed = (await request<unknown[]>(descriptorStore.getAll()))
          .map((value) => parseBrowserDescriptorRecord(value).descriptor)
        assertManagedSkillInstallCapacity(installed, descriptor)
      }
      descriptorStore.put({
        key,
        descriptor
      } satisfies BrowserManagedSkillDescriptorRecord)
      transaction.objectStore(ARCHIVE_STORE).put({
        key,
        revision: descriptor.revision,
        archiveBytes: skill.archiveBytes
      } satisfies BrowserManagedSkillArchiveRecord)
      await completion(transaction)
    },

    async update(descriptor, expected) {
      const parsed = parseStoredManagedSkillDescriptor(descriptor)
      const key = createManagedSkillKey(parsed)
      const transaction = (await open()).transaction(DESCRIPTOR_STORE, 'readwrite', {
        durability: 'strict'
      })
      const store = transaction.objectStore(DESCRIPTOR_STORE)
      const value = await request<unknown>(store.get(key))
      if (value === undefined) {
        transaction.abort()
        throw new Error('The managed Skill is no longer installed')
      }
      const current = parseBrowserDescriptorRecord(value).descriptor
      if (!managedSkillDescriptorsEqual(current, expected)) {
        transaction.abort()
        throw new Error('The managed Skill changed; review its current content before continuing')
      }
      store.put({ key, descriptor: parsed } satisfies BrowserManagedSkillDescriptorRecord)
      await completion(transaction)
    },

    async remove(identity) {
      const db = await open()
      const key = createManagedSkillKey(identity)
      const transaction = db.transaction([DESCRIPTOR_STORE, ARCHIVE_STORE], 'readwrite', {
        durability: 'strict'
      })
      const current = await request<unknown>(transaction.objectStore(DESCRIPTOR_STORE).get(key))
      if (current === undefined) throw new Error('The managed Skill is no longer installed')
      const record = parseBrowserDescriptorRecord(current)
      if (record.descriptor.revision !== identity.revision) {
        transaction.abort()
        throw new Error('The managed Skill changed; review its current content before continuing')
      }
      transaction.objectStore(DESCRIPTOR_STORE).delete(record.key)
      transaction.objectStore(ARCHIVE_STORE).delete(record.key)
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

function parseBrowserDescriptorRecord(value: unknown): BrowserManagedSkillDescriptorRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('The managed Skill registry is invalid')
  }
  const candidate = value as Partial<BrowserManagedSkillDescriptorRecord>
  const descriptor = parseStoredManagedSkillDescriptor(candidate.descriptor)
  if (candidate.key !== createManagedSkillKey(descriptor)) {
    throw new Error('The managed Skill registry is invalid')
  }
  return {
    key: createManagedSkillKey(descriptor),
    descriptor
  }
}

function parseBrowserArchiveRecord(
  value: unknown,
  key: string,
  revision: string
): BrowserManagedSkillArchiveRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('The managed Skill content is unavailable')
  }
  const candidate = value as Partial<BrowserManagedSkillArchiveRecord>
  if (candidate.key !== key || candidate.revision !== revision ||
    !(candidate.archiveBytes instanceof Uint8Array)) {
    throw new Error('The managed Skill content does not match its descriptor')
  }
  return {
    key,
    revision,
    archiveBytes: candidate.archiveBytes
  }
}

/** Callback-backed embeddings keep installation state inside the mounted host. */
export function createMemoryManagedSkillStorage(): ManagedSkillStorage & {
  dispose(): void
} {
  const skills = new Map<string, StoredManagedSkill>()
  let disposed = false
  const ensureOpen = (): void => {
    if (disposed) throw new Error('Managed Skill storage is closed')
  }
  return {
    async list(workspaceRootPath) {
      ensureOpen()
      return [...skills.values()]
        .map((skill) => parseStoredManagedSkillDescriptor(skill.descriptor))
        .filter((skill) =>
          skill.scope === 'user' || skill.workspaceRootPath === workspaceRootPath
        )
    },
    async get(identity: ManagedSkillIdentity) {
      ensureOpen()
      const stored = skills.get(createManagedSkillKey(identity))
      return stored ? parseStoredManagedSkillDescriptor(stored.descriptor) : null
    },
    async load(identity: ManagedSkillIdentity) {
      ensureOpen()
      const stored = skills.get(createManagedSkillKey(identity))
      const verified = stored ? await verifyStoredManagedSkill(structuredClone(stored)) : null
      ensureOpen()
      return verified
    },
    async put(skill, expected) {
      ensureOpen()
      const descriptor = parseStoredManagedSkillDescriptor(skill.descriptor)
      const key = createManagedSkillKey(descriptor)
      const current = skills.get(key)?.descriptor ?? null
      if (!managedSkillDescriptorsEqual(current, expected)) {
        throw new Error('The installed Skill changed after this review; review it again')
      }
      if (current === null) {
        assertManagedSkillInstallCapacity(
          [...skills.values()].map((stored) => stored.descriptor),
          descriptor
        )
      }
      skills.set(key, structuredClone({ ...skill, descriptor }))
    },
    async update(descriptor, expected) {
      ensureOpen()
      const key = createManagedSkillKey(descriptor)
      const current = skills.get(key)
      if (!current) throw new Error('The managed Skill is no longer installed')
      if (!managedSkillDescriptorsEqual(current.descriptor, expected)) {
        throw new Error('The managed Skill changed; review its current content before continuing')
      }
      current.descriptor = parseStoredManagedSkillDescriptor(descriptor)
    },
    async remove(request) {
      ensureOpen()
      const key = createManagedSkillKey(request)
      const current = skills.get(key)
      if (!current) throw new Error('The managed Skill is no longer installed')
      if (current.descriptor.revision !== request.revision) {
        throw new Error('The managed Skill changed; review its current content before continuing')
      }
      skills.delete(key)
    },
    dispose() {
      if (disposed) return
      disposed = true
      skills.clear()
    }
  }
}

function request<T>(value: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    value.onsuccess = () => resolve(value.result)
    value.onerror = () => reject(value.error ?? new Error('Managed Skill storage is unavailable'))
  })
}

function completion(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(
      transaction.error ?? new Error('Managed Skill storage update was cancelled')
    )
    transaction.onerror = () => undefined
  })
}
