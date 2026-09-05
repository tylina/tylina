import { readFile, readdir } from 'node:fs/promises'
import { extname, join, posix } from 'node:path'

import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import {
  createVirtualWorkspacePath,
  isPersistedDraftWorkspaceRootPath
} from '@tylina/editor-host/virtual-workspace-path'
import { decodeEditableUtf8Text } from '@tylina/editor-host/workspace-text-content'

interface StorageFolderEntry {
  storagePath: string
  relativePath: string
}

export async function createWorkspaceRecordFromStorageFolder({
  storageRootPath,
  virtualRootPath,
  mainRelativePath
}: {
  storageRootPath: string
  virtualRootPath: string
  mainRelativePath: string
}): Promise<PersistedWorkspaceRecord> {
  const entries = await scanStorageFolder(storageRootPath)
  const files: PersistedWorkspaceRecord['files'] = {}
  const resources: PersistedWorkspaceRecord['resources'] = {}
  for (const entry of entries) {
    const virtualPath = createVirtualPath(virtualRootPath, entry.relativePath)
    const bytes = await readFile(entry.storagePath)
    const text = decodeEditableUtf8Text(bytes, entry.relativePath)
    if (text !== null) {
      files[virtualPath] = {
        path: virtualPath,
        contents: text
      }
      continue
    }

    const resourceKind = createWorkspaceResourceKind(entry.relativePath)
    resources[virtualPath] = {
      path: virtualPath,
      kind: resourceKind ?? 'other',
      contentsBase64: bytes.toString('base64')
    }
  }

  const mainFilePath = createVirtualPath(virtualRootPath, mainRelativePath)
  if (!files[mainFilePath]) {
    throw new Error(`Template entrypoint was not initialized: ${mainRelativePath}`)
  }

  return {
    rootPath: virtualRootPath,
    mainFilePath,
    activeSourceFilePath: mainFilePath,
    files,
    resources
  }
}

async function scanStorageFolder(rootPath: string): Promise<StorageFolderEntry[]> {
  const entries: StorageFolderEntry[] = []
  await scanStorageFolderInto({ rootPath, relativeParts: [], entries })
  return entries.sort((left, right) => left.relativePath.localeCompare(right.relativePath, 'en'))
}

async function scanStorageFolderInto({
  rootPath,
  relativeParts,
  entries
}: {
  rootPath: string
  relativeParts: string[]
  entries: StorageFolderEntry[]
}): Promise<void> {
  const currentPath = join(rootPath, ...relativeParts)
  const directoryEntries = await readdir(currentPath, { withFileTypes: true })
  for (const entry of directoryEntries.sort((left, right) =>
    left.name.localeCompare(right.name, 'en')
  )) {
    if (entry.name.startsWith('.') || entry.name.endsWith('.tmp')) {
      continue
    }

    const nextRelativeParts = [...relativeParts, entry.name]
    if (entry.isDirectory()) {
      await scanStorageFolderInto({ rootPath, relativeParts: nextRelativeParts, entries })
      continue
    }

    if (!entry.isFile()) {
      continue
    }

    entries.push({
      storagePath: join(rootPath, ...nextRelativeParts),
      relativePath: nextRelativeParts.join('/')
    })
  }
}

function createWorkspaceResourceKind(
  path: string
): PersistedWorkspaceRecord['resources'][string]['kind'] | null {
  const extension = extname(path).toLowerCase()
  if (
    extension === '.svg' ||
    extension === '.png' ||
    extension === '.jpg' ||
    extension === '.jpeg' ||
    extension === '.gif' ||
    extension === '.webp'
  ) {
    return 'image'
  }
  if (extension === '.bib') {
    return 'bibliography'
  }
  if (
    extension === '.csv' ||
    extension === '.json' ||
    extension === '.toml' ||
    extension === '.yaml' ||
    extension === '.yml'
  ) {
    return 'data'
  }
  if (
    extension === '.ttf' ||
    extension === '.otf' ||
    extension === '.woff' ||
    extension === '.woff2'
  ) {
    return 'font'
  }
  return null
}

function createVirtualPath(rootPath: string, relativePath: string): string {
  const normalizedRelativePath = normalizeRelativePath(relativePath)
  if (isPersistedDraftWorkspaceRootPath(rootPath)) {
    return createVirtualWorkspacePath({
      rootPath,
      relativePath: normalizedRelativePath
    })
  }

  return join(rootPath, normalizedRelativePath)
}

function normalizeRelativePath(path: string): string {
  const normalizedPath = posix.normalize(path)
  if (
    !path ||
    path.includes('\\') ||
    posix.isAbsolute(path) ||
    normalizedPath === '.' ||
    normalizedPath === '..' ||
    normalizedPath.startsWith('../')
  ) {
    throw new Error(`Invalid template relative path: ${path}`)
  }
  return normalizedPath
}
