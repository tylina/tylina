import { lstat, open, readdir, realpath } from 'node:fs/promises'
import { isAbsolute, join, relative, sep } from 'node:path'
import type { TypstPackageCatalogEntry } from '../package-catalog'
import {
  createPackageInspector,
  type InspectPackage,
  type LoadPackageInspectionCatalog
} from '../package-inspector'
import type {
  ResolvePackageSource,
  ResolvedPackageSource
} from '../package-inspection'
import { normalizePortableRelativePath } from '../paths'
import type { ExecuteTinymistCommand } from './types'

const MAX_PACKAGE_DIRECTORY_ENTRIES = 4_096

export function createTinymistPackageInspector({
  executeTinymistCommand,
  loadCatalog
}: {
  executeTinymistCommand: ExecuteTinymistCommand
  loadCatalog: LoadPackageInspectionCatalog
}): InspectPackage {
  return createPackageInspector({
    loadCatalog,
    resolvePackage: createTinymistPackageSourceResolver({ executeTinymistCommand })
  })
}

export function createTinymistPackageSourceResolver({
  executeTinymistCommand
}: {
  executeTinymistCommand: ExecuteTinymistCommand
}): ResolvePackageSource {
  return async (entry, signal) => {
    signal?.throwIfAborted()
    await executeTinymistCommand('tinymist.getResources', [
      '/package/docs',
      {
        path: '',
        namespace: entry.namespace,
        name: entry.name,
        version: entry.version
      }
    ], signal)
    signal?.throwIfAborted()
    const roots = packageRoots(
      await executeTinymistCommand('tinymist.getResources', ['/dir/package'], signal)
    )
    signal?.throwIfAborted()
    const rootPath = await findExactPackageRoot(entry, roots)
    if (!rootPath) {
      throw new Error(`Tinymist resolved ${entry.spec}, but its package root is unavailable`)
    }
    return nodePackageSource(rootPath, entry.entrypoint)
  }
}

function packageRoots(value: unknown): string[] {
  if (!Array.isArray(value)) {
    throw new Error('Tinymist returned invalid package directories')
  }
  const roots = value.filter(
    (candidate): candidate is string => typeof candidate === 'string' && isAbsolute(candidate)
  )
  if (!roots.length) throw new Error('Tinymist returned no absolute package directory')
  return roots
}

async function findExactPackageRoot(
  entry: TypstPackageCatalogEntry,
  roots: string[]
): Promise<string | null> {
  const segments = [
    packageSegment(entry.namespace, 'namespace'),
    packageSegment(entry.name, 'name'),
    packageSegment(entry.version, 'version')
  ]
  for (const root of roots) {
    try {
      const [canonicalRoot, packageRoot, metadata] = await Promise.all([
        realpath(root),
        realpath(join(root, ...segments)),
        lstat(join(root, ...segments))
      ])
      if (
        metadata.isDirectory() &&
        !metadata.isSymbolicLink() &&
        isPathAtOrInside(canonicalRoot, packageRoot)
      ) return packageRoot
    } catch (error) {
      if (!isMissingPathError(error)) throw error
    }
  }
  return null
}

function packageSegment(value: string, label: string): string {
  if (!value || value === '.' || value === '..' || value.includes('/') || value.includes('\\')) {
    throw new Error(`Package ${label} is invalid: ${value}`)
  }
  return value
}

function nodePackageSource(
  rootPath: string,
  entrypoint: string
): ResolvedPackageSource {
  return {
    entrypoint,
    async readFile(path, maximumBytes, signal) {
      signal?.throwIfAborted()
      const normalized = normalizePortableRelativePath(path, 'Package file')
      const filePath = join(rootPath, ...normalized.split('/'))
      let metadata
      try {
        metadata = await lstat(filePath)
      } catch (error) {
        if (isMissingPathError(error)) return null
        throw error
      }
      if (!metadata.isFile() || metadata.isSymbolicLink()) {
        throw new Error(`Package path is not a regular file: ${normalized}`)
      }
      const canonical = await realpath(filePath)
      if (!isPathAtOrInside(rootPath, canonical)) {
        throw new Error(`Package file is outside its resolved root: ${normalized}`)
      }
      if (!Number.isSafeInteger(metadata.size) || metadata.size < 0) {
        throw new Error('Package file size is invalid')
      }
      const length = Math.min(metadata.size, maximumBytes)
      const handle = await open(canonical, 'r')
      try {
        const buffer = Buffer.alloc(length)
        const { bytesRead } = await handle.read(buffer, 0, length, 0)
        signal?.throwIfAborted()
        return {
          path: normalized,
          bytes: metadata.size,
          prefix: new Uint8Array(buffer.buffer.slice(
            buffer.byteOffset,
            buffer.byteOffset + bytesRead
          ))
        }
      } finally {
        await handle.close()
      }
    },
    async listFiles({ limit, maxDepth }, signal) {
      const paths: string[] = []
      let entries = 0
      let truncated = false
      const visit = async (segments: string[]): Promise<boolean> => {
        signal?.throwIfAborted()
        const children = await readdir(join(rootPath, ...segments), { withFileTypes: true })
        children.sort((left, right) => left.name.localeCompare(right.name, 'en'))
        for (const child of children) {
          signal?.throwIfAborted()
          if (++entries > MAX_PACKAGE_DIRECTORY_ENTRIES) {
            throw new Error('Package file inventory exceeds its entry budget')
          }
          const next = [...segments, child.name]
          if (child.isSymbolicLink()) {
            throw new Error(`Package contains a symbolic link: ${next.join('/')}`)
          }
          if (child.isDirectory()) {
            if (next.length > maxDepth) {
              truncated = true
              continue
            }
            if (!await visit(next)) return false
            continue
          }
          if (!child.isFile()) {
            throw new Error(`Package contains an unsupported entry: ${next.join('/')}`)
          }
          if (paths.length >= limit) {
            truncated = true
            return false
          }
          paths.push(normalizePortableRelativePath(next.join('/'), 'Package file'))
        }
        return true
      }
      await visit([])
      return { paths, truncated }
    }
  }
}

function isPathAtOrInside(rootPath: string, candidatePath: string): boolean {
  const relativePath = relative(rootPath, candidatePath)
  return relativePath === '' || (
    !isAbsolute(relativePath) &&
    relativePath !== '..' &&
    !relativePath.startsWith(`..${sep}`)
  )
}

function isMissingPathError(error: unknown): boolean {
  return error instanceof Error &&
    'code' in error &&
    (error as NodeJS.ErrnoException).code === 'ENOENT'
}
