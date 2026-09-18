import { unzipSync } from 'fflate'

import { isCanonicalVirtualWorkspaceRelativePath } from '@tylina/editor-host/virtual-workspace-path'
import { sha256 } from './crypto'
import { readStandardSkillMetadata } from './managed-skill-archive'
import { parseCoreSkillCollectionCatalog } from './core-skill-catalog'
import {
  MAX_CORE_SKILL_COLLECTION_ARCHIVE_BYTES,
  type CoreSkillCollectionDescriptor,
  type CoreSkillCollectionRelease
} from './core-skill-collection'

const MAX_COLLECTION_EXPANDED_BYTES = 64 * 1024 * 1024
const MAX_COLLECTION_FILE_BYTES = 8 * 1024 * 1024
const MAX_COLLECTION_FILES = 4096
const MAX_COLLECTION_PATH_BYTES = 1024
const MAX_COLLECTION_CATALOG_BYTES = 1024 * 1024

export interface CoreSkillCollectionFile {
  path: string
  bytes: Uint8Array<ArrayBuffer>
}

export interface PreparedCoreSkillCollection {
  descriptor: CoreSkillCollectionDescriptor
  files: CoreSkillCollectionFile[]
  totalBytes: number
}

export async function prepareCoreSkillCollectionArchive({
  bytes,
  expected
}: {
  bytes: Uint8Array<ArrayBuffer>
  expected?: CoreSkillCollectionRelease
}): Promise<PreparedCoreSkillCollection> {
  if (bytes.byteLength < 1 ||
    bytes.byteLength > MAX_CORE_SKILL_COLLECTION_ARCHIVE_BYTES) {
    throw new Error('Core Skill collection archive exceeds its byte limit')
  }
  if (expected && (bytes.byteLength !== expected.archive.bytes ||
    await sha256(bytes) !== expected.archive.sha256)) {
    throw new Error('Core Skill collection archive does not match its release manifest')
  }
  const files = extractCollectionFiles(bytes)
  const catalogFile = files.find(({ path }) => path === 'skills/catalog.json')
  if (!catalogFile || catalogFile.bytes.byteLength > MAX_COLLECTION_CATALOG_BYTES) {
    throw new Error('Core Skill collection catalog is missing or too large')
  }
  const catalog = parseCoreSkillCollectionCatalog(catalogFile.bytes)
  if (expected && (catalog.descriptor.version !== expected.version ||
    catalog.descriptor.minimumTylinaVersion !== expected.minimumTylinaVersion)) {
    throw new Error('Core Skill collection metadata does not match its release manifest')
  }
  const filesByPath = new Map(files.map((file) => [file.path, file.bytes]))
  for (const skill of catalog.skills) {
    const entrypoint = `skills/${skill.id}/SKILL.md`
    const contents = filesByPath.get(entrypoint)
    if (!contents) {
      throw new Error(`Core Skill collection is missing ${skill.id}`)
    }
    const metadata = await readStandardSkillMetadata(contents)
    if (metadata.name !== skill.id) {
      throw new Error(`Core Skill catalog identity does not match ${skill.id}`)
    }
  }
  return {
    descriptor: catalog.descriptor,
    files,
    totalBytes: files.reduce((total, file) => total + file.bytes.byteLength, 0)
  }
}

function extractCollectionFiles(
  archiveBytes: Uint8Array<ArrayBuffer>
): CoreSkillCollectionFile[] {
  const paths = new Set<string>()
  let fileCount = 0
  let expandedBytes = 0
  const extracted = unzipSync(archiveBytes, {
    filter(entry) {
      const directory = entry.name.endsWith('/')
      const path = directory ? entry.name.slice(0, -1) : entry.name
      validateCollectionPath(path)
      if (directory) return false
      if (paths.has(path)) throw new Error('Core Skill collection contains a duplicate path')
      paths.add(path)
      if (++fileCount > MAX_COLLECTION_FILES) {
        throw new Error('Core Skill collection contains too many files')
      }
      if (!Number.isSafeInteger(entry.originalSize) || entry.originalSize < 0 ||
        entry.originalSize > MAX_COLLECTION_FILE_BYTES) {
        throw new Error('Core Skill collection file exceeds its byte limit')
      }
      expandedBytes += entry.originalSize
      if (expandedBytes > MAX_COLLECTION_EXPANDED_BYTES) {
        throw new Error('Core Skill collection exceeds its expanded byte limit')
      }
      return true
    }
  })
  const files = Object.entries(extracted).map(([path, value]) => ({
    path,
    bytes: new Uint8Array(value)
  })).sort((left, right) => left.path.localeCompare(right.path, 'en'))
  for (const { path } of files) {
    let separator = path.indexOf('/')
    while (separator >= 0) {
      if (paths.has(path.slice(0, separator))) {
        throw new Error('Core Skill collection contains a conflicting path')
      }
      separator = path.indexOf('/', separator + 1)
    }
  }
  const actualBytes = files.reduce((total, file) => {
    if (file.bytes.byteLength > MAX_COLLECTION_FILE_BYTES) {
      throw new Error('Core Skill collection file exceeds its byte limit')
    }
    return total + file.bytes.byteLength
  }, 0)
  if (files.length !== fileCount || actualBytes > MAX_COLLECTION_EXPANDED_BYTES) {
    throw new Error('Core Skill collection archive is inconsistent')
  }
  return files
}

function validateCollectionPath(path: string): void {
  if (!path || !isCanonicalVirtualWorkspaceRelativePath(path) ||
    new TextEncoder().encode(path).byteLength > MAX_COLLECTION_PATH_BYTES ||
    /[\u0000-\u001f\u007f]/u.test(path) ||
    (path !== 'LICENSE' && !path.startsWith('skills/'))) {
    throw new Error('Core Skill collection contains an invalid path')
  }
}
