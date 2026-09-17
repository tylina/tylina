import {
  CORE_SKILL_COLLECTION_MANIFEST_URL,
  MAX_CORE_SKILL_COLLECTION_ARCHIVE_BYTES,
  createCoreSkillCollectionResourceReader,
  describeCoreSkillResources,
  isCoreSkillCollectionCompatible,
  isNewerCoreSkillCollection,
  listCoreSkillResources,
  parseCoreSkillCollectionDescriptor,
  readCoreSkillCollectionArchiveResponse,
  readCoreSkillCollectionManifestResponse,
  selectCoreSkillCollectionRelease,
  type CoreSkillCollectionDescriptor,
  type CoreSkillResourceEntry
} from '@tylina/agent-tools/core-skill-collection'
import {
  collection as bundledSkillCollection
} from '../../../../integrations/tylina-skill/skills/catalog.json'
import { createBrowserSkillResourceReader } from '@tylina/agent-tools/skill-assets'
import type { ReadTylinaMcpSkillResource } from '@tylina/agent-tools/skills'
import {
  createBrowserCoreSkillCollectionStorage,
  type BrowserCoreSkillCollectionStorage
} from './core-skill-storage'

const UPDATE_REQUEST_TIMEOUT_MS = 60_000

export interface BrowserCoreSkillCollection {
  descriptor: CoreSkillCollectionDescriptor
  read: ReadTylinaMcpSkillResource
  list(): Promise<CoreSkillResourceEntry[]>
  checkForUpdate(): Promise<boolean>
  dispose(): void
}

export async function createBrowserCoreSkillCollection({
  baseUrl,
  storageName,
  tylinaVersion,
  persistent = true,
  request = fetch,
  storage = persistent
    ? createBrowserCoreSkillCollectionStorage(`${storageName}-core-skills`)
    : null,
  manifestUrl = CORE_SKILL_COLLECTION_MANIFEST_URL
}: {
  baseUrl: URL
  storageName: string
  tylinaVersion: string
  persistent?: boolean
  request?: typeof fetch
  storage?: BrowserCoreSkillCollectionStorage | null
  manifestUrl?: string
}): Promise<BrowserCoreSkillCollection> {
  const lifetime = new AbortController()
  const packaged = createBrowserSkillResourceReader(baseUrl, {
    fetch: request,
    signal: lifetime.signal
  })
  const packagedDescriptor = parseCoreSkillCollectionDescriptor(bundledSkillCollection)
  let selected: {
    descriptor: CoreSkillCollectionDescriptor
    read: ReadTylinaMcpSkillResource
    list(): Promise<CoreSkillResourceEntry[]>
  } = {
    descriptor: packagedDescriptor,
    read: packaged.read,
    list: packaged.list
  }

  if (storage) {
    try {
      const active = await storage.loadActive()
      if (active && isCoreSkillCollectionCompatible(active, tylinaVersion) &&
        isNewerCoreSkillCollection(active, packagedDescriptor)) {
        const reader = createStoredReader(storage, active.version)
        const descriptor = await describeCoreSkillResources(reader)
        if (descriptor.version !== active.version ||
          descriptor.minimumTylinaVersion !== active.minimumTylinaVersion) {
          throw new Error('Stored core Skill collection does not match its catalog')
        }
        const resources = await listCoreSkillResources(reader)
        if (!await storage.has(active.version, [
          'skills/catalog.json',
          ...resources.map(({ path }) => `skills/${path}`)
        ])) throw new Error('Stored core Skill collection is incomplete')
        selected = {
          descriptor,
          read: reader,
          list: () => Promise.resolve(resources.map((entry) => ({ ...entry })))
        }
      }
    } catch {
      // A complete packaged collection is always the startup fallback.
    }
  }

  let installedDescriptor = selected.descriptor
  let checking: Promise<boolean> | null = null
  let disposed = false
  const checkForUpdate = (): Promise<boolean> => {
    if (!storage || disposed) return Promise.resolve(false)
    return checking ??= checkAndInstallUpdate({
      storage,
      current: installedDescriptor,
      tylinaVersion,
      request,
      signal: lifetime.signal,
      manifestUrl
    }).then((installed) => {
      if (!installed) return false
      installedDescriptor = installed
      return true
    }).catch(() => false).finally(() => { checking = null })
  }

  return {
    descriptor: selected.descriptor,
    read: selected.read,
    list: selected.list,
    checkForUpdate,
    dispose() {
      if (disposed) return
      disposed = true
      lifetime.abort()
      packaged.dispose()
      storage?.dispose()
    }
  }
}

async function checkAndInstallUpdate({
  storage,
  current,
  tylinaVersion,
  request,
  signal,
  manifestUrl
}: {
  storage: BrowserCoreSkillCollectionStorage
  current: CoreSkillCollectionDescriptor
  tylinaVersion: string
  request: typeof fetch
  signal: AbortSignal
  manifestUrl: string
}): Promise<CoreSkillCollectionDescriptor | null> {
  const manifestResponse = await request(manifestUrl, {
    method: 'GET',
    credentials: 'omit',
    redirect: 'follow',
    cache: 'no-store',
    headers: { accept: 'application/json' },
    signal: updateRequestSignal(signal)
  })
  const index = await readCoreSkillCollectionManifestResponse(manifestResponse)
  const release = selectCoreSkillCollectionRelease({
    index,
    current,
    tylinaVersion
  })
  if (!release) return null

  const archiveResponse = await request(release.archive.url, {
    method: 'GET',
    credentials: 'omit',
    redirect: 'follow',
    cache: 'no-store',
    headers: { accept: 'application/zip' },
    signal: updateRequestSignal(signal)
  })
  const bytes = await readCoreSkillCollectionArchiveResponse(
    archiveResponse,
    release.archive.bytes
  )
  const { prepareCoreSkillCollectionArchive } = await import(
    '@tylina/agent-tools/core-skill-archive'
  )
  const collection = await prepareCoreSkillCollectionArchive({
    bytes,
    expected: release
  })
  if (!isCoreSkillCollectionCompatible(collection.descriptor, tylinaVersion)) {
    return null
  }
  signal.throwIfAborted()
  await storage.install(collection)
  return collection.descriptor
}

function updateRequestSignal(lifetime: AbortSignal): AbortSignal {
  return AbortSignal.any([
    lifetime,
    AbortSignal.timeout(UPDATE_REQUEST_TIMEOUT_MS)
  ])
}

function createStoredReader(
  storage: BrowserCoreSkillCollectionStorage,
  version: string
): ReadTylinaMcpSkillResource {
  return createCoreSkillCollectionResourceReader({
    read(path, limit) {
      return storage.read(version, path, limit)
    }
  })
}
