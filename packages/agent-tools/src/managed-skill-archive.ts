import { Unzip, UnzipInflate } from 'fflate'

import { isCanonicalVirtualWorkspaceRelativePath } from '@tylina/editor-host/virtual-workspace-path'
import { MAX_MANAGED_SKILL_ARCHIVE_BYTES } from '@tylina/editor-host/managed-skills'
import { MAX_MCP_SKILL_RESOURCE_BYTES } from './skills'

const MAX_ENTRY_BYTES = 8 * 1024 * 1024
const MAX_EXPANDED_BYTES = 32 * 1024 * 1024
const MAX_ENTRIES = 512
const MAX_PATH_BYTES = 1024
const ENTRYPOINT = 'SKILL.md'

export interface ManagedSkillArchiveFile {
  path: string
  bytes: Uint8Array<ArrayBuffer>
}

export interface PreparedManagedSkillArchive {
  id: string
  description: string
  files: ManagedSkillArchiveFile[]
  archiveBytes: Uint8Array<ArrayBuffer>
  totalBytes: number
}

/** Read a standard Skill package without inventing a Tylina-specific manifest. */
export async function prepareManagedSkillArchive({ bytes }: {
  bytes: Uint8Array<ArrayBuffer>
}): Promise<PreparedManagedSkillArchive> {
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_MANAGED_SKILL_ARCHIVE_BYTES) {
    throw new Error('Use a non-empty Skill ZIP no larger than 8 MB')
  }
  const files = extractArchiveFiles(bytes)
  const skillBytes = files.find((file) => file.path === ENTRYPOINT)?.bytes
  if (!skillBytes) throw new Error('A Skill ZIP must contain a root SKILL.md file')
  if (skillBytes.byteLength > MAX_MCP_SKILL_RESOURCE_BYTES) {
    throw new Error('SKILL.md must not exceed 128 KiB')
  }
  const metadata = await readStandardSkillMetadata(skillBytes)
  return {
    id: metadata.name,
    description: metadata.description,
    files,
    archiveBytes: bytes,
    totalBytes: files.reduce((total, file) => total + file.bytes.byteLength, 0)
  }
}

function extractArchiveFiles(bytes: Uint8Array<ArrayBuffer>): ManagedSkillArchiveFile[] {
  let entryCount = 0
  let fileCount = 0
  let expandedBytes = 0
  let declaredExpandedBytes = 0
  const entries: ManagedSkillArchiveFile[] = []
  const discoveredPaths = new Set<string>()
  const archive = new Unzip((entry) => {
    entryCount += 1
    if (entryCount > MAX_ENTRIES) throw new Error('The Skill ZIP exceeds 512 entries')
    const directory = entry.name.endsWith('/')
    const path = validateArchivePath(directory ? entry.name.slice(0, -1) : entry.name)
    if (directory) {
      if (entry.originalSize !== undefined && entry.originalSize !== 0) {
        throw new Error('A Skill ZIP directory entry must be empty')
      }
      entry.ondata = (error, chunk) => {
        if (error) throw error
        if (chunk.byteLength > 0) throw new Error('A Skill ZIP directory entry must be empty')
      }
      entry.start()
      return
    }
    fileCount += 1
    if (discoveredPaths.has(path)) throw new Error('The Skill ZIP contains a duplicate path')
    discoveredPaths.add(path)
    if (entry.originalSize !== undefined) {
      if (!Number.isSafeInteger(entry.originalSize) ||
        entry.originalSize < 0 || entry.originalSize > MAX_ENTRY_BYTES) {
        throw new Error('A Skill ZIP file exceeds the 8 MB expanded limit')
      }
      declaredExpandedBytes += entry.originalSize
      if (declaredExpandedBytes > MAX_EXPANDED_BYTES) {
        throw new Error('The Skill ZIP exceeds the 32 MB expanded limit')
      }
    }
    const chunks: Uint8Array<ArrayBuffer>[] = []
    let fileBytes = 0
    entry.ondata = (error, chunk, final) => {
      if (error) throw error
      fileBytes += chunk.byteLength
      expandedBytes += chunk.byteLength
      if (fileBytes > MAX_ENTRY_BYTES || expandedBytes > MAX_EXPANDED_BYTES) {
        entry.terminate()
        throw new Error('The Skill ZIP exceeds its expanded byte limits')
      }
      chunks.push(new Uint8Array(chunk))
      if (!final) return
      const value = new Uint8Array(fileBytes)
      let offset = 0
      for (const current of chunks) {
        value.set(current, offset)
        offset += current.byteLength
      }
      entries.push({ path, bytes: value })
    }
    entry.start()
  })
  archive.register(UnzipInflate)
  archive.push(bytes, true)
  if (entries.length !== fileCount) {
    throw new Error('The Skill ZIP ended before all files were extracted')
  }

  const wrapper = resolveCommonWrapper(entries.map((entry) => entry.path))
  const normalized = entries.map((entry) => ({
    path: wrapper ? entry.path.slice(wrapper.length + 1) : entry.path,
    bytes: entry.bytes
  })).sort((left, right) => {
    if (left.path === ENTRYPOINT) return right.path === ENTRYPOINT ? 0 : -1
    if (right.path === ENTRYPOINT) return 1
    return left.path < right.path ? -1 : left.path > right.path ? 1 : 0
  })
  const seen = new Set<string>()
  let actualBytes = 0
  for (const file of normalized) {
    if (!isCanonicalVirtualWorkspaceRelativePath(file.path) || seen.has(file.path)) {
      throw new Error('The Skill ZIP contains an invalid or duplicate canonical path')
    }
    seen.add(file.path)
    actualBytes += file.bytes.byteLength
    if (file.bytes.byteLength > MAX_ENTRY_BYTES || actualBytes > MAX_EXPANDED_BYTES) {
      throw new Error('The Skill ZIP exceeds its expanded byte limits')
    }
  }
  return normalized
}

function validateArchivePath(path: string): string {
  if (
    !isCanonicalVirtualWorkspaceRelativePath(path) ||
    new TextEncoder().encode(path).byteLength > MAX_PATH_BYTES ||
    /[\u0000-\u001f\u007f]/u.test(path)
  ) {
    throw new Error('The Skill ZIP contains an invalid path')
  }
  return path
}

function resolveCommonWrapper(paths: string[]): string | null {
  if (paths.includes(ENTRYPOINT)) return null
  const roots = new Set(paths.map((path) => path.split('/')[0]))
  if (roots.size !== 1 || paths.some((path) => !path.includes('/'))) return null
  return roots.values().next().value ?? null
}

export async function readStandardSkillMetadata(bytes: Uint8Array<ArrayBuffer>): Promise<{
  name: string
  description: string
}> {
  const text = decodeText(bytes)
  const lines = text.split(/\r?\n/u)
  if (lines[0] !== '---') throw new Error('SKILL.md must start with YAML frontmatter')
  const endOffset = lines.slice(1).findIndex((line) => line === '---')
  if (endOffset < 0) throw new Error('SKILL.md frontmatter is missing its closing delimiter')
  const { isMap, parseDocument } = await import('yaml')
  const document = parseDocument(lines.slice(1, endOffset + 1).join('\n'), {
    schema: 'failsafe',
    strict: true,
    stringKeys: true,
    uniqueKeys: true
  })
  if (document.errors.length > 0 || !isMap(document.contents)) {
    throw new Error('SKILL.md frontmatter is not valid YAML metadata')
  }
  const name = document.get('name')
  const description = document.get('description')
  if (typeof name !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(name) ||
    name.length > 64) {
    throw new Error('SKILL.md name must use lowercase letters, numbers, and hyphens')
  }
  if (typeof description !== 'string' || description.trim() !== description ||
    description.length === 0 || description.length > 1024 ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(description)) {
    throw new Error('SKILL.md description must be non-empty text no longer than 1024 characters')
  }
  return { name, description }
}

function decodeText(bytes: Uint8Array<ArrayBuffer>): string {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    throw new Error('SKILL.md is not valid UTF-8 text')
  }
}
