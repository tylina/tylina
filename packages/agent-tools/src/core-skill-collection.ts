import semver from 'semver'

import {
  createSkillResourceReader,
  type ReadTylinaMcpSkillResource
} from './skills'
import { readStandardSkillMetadata } from './managed-skill-archive'
import {
  isCoreSkillCollectionCompatible,
  isNewerCoreSkillCollection,
  parseCoreSkillCollectionCatalog,
  parseCoreSkillCollectionDescriptor,
  parseCoreSkillCollectionVersion,
  type CoreSkillCollectionDescriptor
} from './core-skill-catalog'

export {
  isCoreSkillCollectionCompatible,
  isNewerCoreSkillCollection,
  parseCoreSkillCollectionCatalog,
  parseCoreSkillCollectionDescriptor,
  parseCoreSkillCollectionVersion,
  type CoreSkillCollectionDescriptor
} from './core-skill-catalog'

export const CORE_SKILL_COLLECTION_MANIFEST_URL =
  'https://github.com/tylina/tylina-skill/releases/latest/download/tylina-skill-release.json'
export const MAX_CORE_SKILL_COLLECTION_ARCHIVE_BYTES = 32 * 1024 * 1024
const MAX_COLLECTION_MANIFEST_BYTES = 32 * 1024
const MAX_SKILL_METADATA_READ_CONCURRENCY = 4

export interface CoreSkillCollectionRelease extends CoreSkillCollectionDescriptor {
  archive: {
    url: string
    bytes: number
    sha256: string
  }
}

export interface CoreSkillCollectionReleaseIndex {
  schemaVersion: 1
  channel: 'stable'
  releases: CoreSkillCollectionRelease[]
}

export interface CoreSkillResourceEntry {
  id: string
  path: string
  description: string
}

const coreSkillResourceMetadata = new WeakMap<
  ReadTylinaMcpSkillResource,
  Promise<readonly CoreSkillResourceEntry[]>
>()

export function normalizeCoreSkillCollectionRelease(
  value: unknown
): CoreSkillCollectionRelease | null {
  if (!isRecord(value)) return null
  const version = normalizeStableVersion(value.version)
  const minimumTylinaVersion = normalizeStableVersion(value.minimumTylinaVersion)
  if (!version || !minimumTylinaVersion || !isRecord(value.archive)) return null
  const archive = value.archive
  const bytes = archive.bytes
  const digest = archive.sha256
  if (!Number.isSafeInteger(bytes) || (bytes as number) < 1 ||
    (bytes as number) > MAX_CORE_SKILL_COLLECTION_ARCHIVE_BYTES ||
    typeof digest !== 'string' || !/^[a-f0-9]{64}$/u.test(digest)) return null
  const url = normalizeArchiveUrl(archive.url, version)
  return url ? {
    version,
    minimumTylinaVersion,
    archive: { url, bytes: bytes as number, sha256: digest }
  } : null
}

export function normalizeCoreSkillCollectionReleaseIndex(
  value: unknown
): CoreSkillCollectionReleaseIndex | null {
  if (!isRecord(value) || value.schemaVersion !== 1 ||
    value.channel !== 'stable' || !Array.isArray(value.releases) ||
    value.releases.length < 1 || value.releases.length > 64) return null
  const releases: CoreSkillCollectionRelease[] = []
  const versions = new Set<string>()
  for (const item of value.releases) {
    const release = normalizeCoreSkillCollectionRelease(item)
    if (!release || versions.has(release.version)) return null
    versions.add(release.version)
    releases.push(release)
  }
  releases.sort((left, right) => semver.rcompare(left.version, right.version))
  return { schemaVersion: 1, channel: 'stable', releases }
}

export function selectCoreSkillCollectionRelease({
  index,
  current,
  tylinaVersion
}: {
  index: CoreSkillCollectionReleaseIndex
  current: CoreSkillCollectionDescriptor
  tylinaVersion: string
}): CoreSkillCollectionRelease | null {
  return index.releases.find((release) =>
    isCoreSkillCollectionCompatible(release, tylinaVersion) &&
    isNewerCoreSkillCollection(release, current)
  ) ?? null
}

export async function readCoreSkillCollectionManifestResponse(
  response: Response
): Promise<CoreSkillCollectionReleaseIndex> {
  if (!response.ok) throw new Error(`Core Skill update manifest HTTP ${response.status}`)
  const declaredLength = readDeclaredLength(response)
  if (declaredLength !== null && declaredLength > MAX_COLLECTION_MANIFEST_BYTES) {
    throw new Error('Core Skill update manifest is too large')
  }
  const bytes = await readBoundedResponseBody(
    response,
    MAX_COLLECTION_MANIFEST_BYTES,
    'Core Skill update manifest is too large'
  )
  let value: unknown
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    throw new Error('Core Skill update manifest is invalid')
  }
  const index = normalizeCoreSkillCollectionReleaseIndex(value)
  if (!index) throw new Error('Core Skill update manifest is invalid')
  return index
}

export async function readCoreSkillCollectionArchiveResponse(
  response: Response,
  expectedBytes: number
): Promise<Uint8Array<ArrayBuffer>> {
  if (!response.ok || !response.body) {
    throw new Error(`Core Skill collection archive HTTP ${response.status}`)
  }
  if (expectedBytes < 1 || expectedBytes > MAX_CORE_SKILL_COLLECTION_ARCHIVE_BYTES) {
    throw new Error('Core Skill collection archive exceeds its byte limit')
  }
  const declaredLength = readDeclaredLength(response)
  if (declaredLength !== null && declaredLength !== expectedBytes) {
    throw new Error('Core Skill collection archive length does not match its manifest')
  }
  const bytes = await readBoundedResponseBody(
    response,
    expectedBytes,
    'Core Skill collection archive exceeds its declared length'
  )
  if (bytes.byteLength !== expectedBytes) {
    throw new Error('Core Skill collection archive length does not match its manifest')
  }
  return bytes
}

export async function listCoreSkillResources(
  read: ReadTylinaMcpSkillResource
): Promise<CoreSkillResourceEntry[]> {
  let pending = coreSkillResourceMetadata.get(read)
  if (!pending) {
    pending = loadCoreSkillResourceMetadata(read)
    coreSkillResourceMetadata.set(read, pending)
    void pending.catch(() => {
      if (coreSkillResourceMetadata.get(read) === pending) {
        coreSkillResourceMetadata.delete(read)
      }
    })
  }
  return (await pending).map((entry) => ({ ...entry }))
}

async function loadCoreSkillResourceMetadata(
  read: ReadTylinaMcpSkillResource
): Promise<readonly CoreSkillResourceEntry[]> {
  const catalog = await readCoreSkillCollectionCatalog(read)
  return mapWithConcurrency(catalog.skills, MAX_SKILL_METADATA_READ_CONCURRENCY, async ({ id }) => {
    const path = `${id}/SKILL.md`
    const resource = await read({ path })
    if (!resource.available) {
      throw new Error(`Core Skill entrypoint is unavailable: ${path}`)
    }
    const metadata = await readStandardSkillMetadata(
      new TextEncoder().encode(resource.content)
    )
    if (metadata.name !== id) {
      throw new Error(`Core Skill metadata does not match its catalog entry: ${id}`)
    }
    return { id, path, description: metadata.description }
  })
}

async function mapWithConcurrency<Input, Output>(
  values: readonly Input[],
  concurrency: number,
  project: (value: Input) => Promise<Output>
): Promise<Output[]> {
  const results = new Array<Output>(values.length)
  let nextIndex = 0
  const worker = async () => {
    while (nextIndex < values.length) {
      const index = nextIndex++
      results[index] = await project(values[index])
    }
  }
  await Promise.all(Array.from(
    { length: Math.min(concurrency, values.length) },
    worker
  ))
  return results
}

export async function describeCoreSkillResources(
  read: ReadTylinaMcpSkillResource
): Promise<CoreSkillCollectionDescriptor> {
  return (await readCoreSkillCollectionCatalog(read)).descriptor
}

async function readCoreSkillCollectionCatalog(
  read: ReadTylinaMcpSkillResource
) {
  const result = await read({ path: 'catalog.json' })
  if (!result.available) throw new Error(`Core Skill catalog is unavailable: ${result.error}`)
  return parseCoreSkillCollectionCatalog(new TextEncoder().encode(result.content))
}

export function createCoreSkillCollectionResourceReader({
  read
}: {
  read(path: string, limit: number, signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer>>
}): ReadTylinaMcpSkillResource {
  return createSkillResourceReader({
    read(path, limit, signal) {
      return signal
        ? read(`skills/${path}`, limit, signal)
        : read(`skills/${path}`, limit)
    }
  })
}

function normalizeStableVersion(value: unknown): string | null {
  if (typeof value !== 'string' || semver.valid(value) !== value ||
    semver.prerelease(value) !== null) return null
  return value
}

async function readBoundedResponseBody(
  response: Response,
  limit: number,
  limitMessage: string
): Promise<Uint8Array<ArrayBuffer>> {
  if (!response.body) throw new Error('Core Skill update response has no body')
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  let done = false
  try {
    while (true) {
      const result = await reader.read()
      if (result.done) {
        done = true
        break
      }
      size += result.value.byteLength
      if (size > limit) throw new Error(limitMessage)
      chunks.push(result.value)
    }
  } finally {
    if (!done) await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
}

function readDeclaredLength(response: Response): number | null {
  const value = response.headers.get('content-length')
  if (value === null) return null
  const length = Number(value)
  return Number.isSafeInteger(length) && length >= 0 ? length : null
}

function normalizeArchiveUrl(value: unknown, version: string): string | null {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    const expected = `/tylina/tylina-skill/releases/download/v${version}/tylina-skill-${version}.zip`
    return url.protocol === 'https:' && url.hostname === 'github.com' &&
      url.pathname === expected && !url.username && !url.password &&
      !url.search && !url.hash ? url.href : null
  } catch {
    return null
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
