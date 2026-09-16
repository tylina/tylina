import type { TypstPackageCatalogEntry } from './package-catalog'
import { DOCUMENTATION_FILE_NAMES } from './inspection-content'
import { normalizePortableRelativePath } from './paths'

export const PACKAGE_INSPECTION_SECTIONS = [
  'documentation',
  'manifest',
  'entrypoint',
  'files',
  'source'
] as const

export type PackageInspectionSection =
  (typeof PACKAGE_INSPECTION_SECTIONS)[number]

export const MAX_PACKAGE_INSPECTION_SPEC_LENGTH = 512
export const MAX_PACKAGE_INSPECTION_PATH_LENGTH = 1_024
export const MAX_PACKAGE_INSPECTION_TEXT_BYTES = 64 * 1_024
export const MAX_PACKAGE_INSPECTION_FILES = 256
export const MAX_PACKAGE_INSPECTION_DEPTH = 16

export interface PackageInspectionRequest {
  spec: string
  include: PackageInspectionSection[]
  path?: string
}

export interface PackageInspectionText {
  path: string
  mediaType: 'text/markdown' | 'text/plain' | 'application/toml' | 'text/x-typst'
  bytes: number
  content: string
  truncated: boolean
}

export interface PackageInspectionSuccess {
  available: true
  package: TypstPackageCatalogEntry
  documentation?: PackageInspectionText | null
  manifest?: PackageInspectionText
  entrypoint?: PackageInspectionText
  files?: {
    paths: string[]
    truncated: boolean
  }
  source?: PackageInspectionText
}

export interface PackageInspectionFailure {
  available: false
  spec: string
  error: string
}

export type PackageInspectionResult =
  | PackageInspectionSuccess
  | PackageInspectionFailure

export interface ResolvedPackageFile {
  path: string
  bytes: number
  prefix: Uint8Array<ArrayBuffer>
}

export interface ResolvedPackageSource {
  entrypoint: string
  readFile(
    path: string,
    maximumBytes: number,
    signal?: AbortSignal
  ): Promise<ResolvedPackageFile | null>
  listFiles(
    options: { limit: number; maxDepth: number },
    signal?: AbortSignal
  ): Promise<{ paths: string[]; truncated: boolean }>
}

export type ResolvePackageSource = (
  entry: TypstPackageCatalogEntry,
  signal?: AbortSignal
) => Promise<ResolvedPackageSource>

export async function inspectResolvedPackage({
  entry,
  request,
  resolvePackage,
  signal
}: {
  entry: TypstPackageCatalogEntry
  request: PackageInspectionRequest
  resolvePackage: ResolvePackageSource
  signal?: AbortSignal
}): Promise<PackageInspectionSuccess> {
  const path = requirePackageInspectionRequest(request)
  if (request.spec !== entry.spec) {
    throw new Error('Package inspection metadata does not match the requested version')
  }
  signal?.throwIfAborted()
  const resolved = await resolvePackage(entry, signal)
  signal?.throwIfAborted()
  const entrypoint = normalizePortableRelativePath(
    resolved.entrypoint,
    'Package entrypoint'
  )
  if (entrypoint !== entry.entrypoint) {
    throw new Error('The exact package manifest does not match the catalog entrypoint')
  }
  const sections = new Set(request.include)
  const result: PackageInspectionSuccess = { available: true, package: entry }

  if (sections.has('documentation')) {
    result.documentation = await readDocumentation(resolved, signal)
  }
  if (sections.has('manifest')) {
    result.manifest = await readRequiredText(
      resolved,
      'typst.toml',
      'application/toml',
      signal
    )
  }
  if (sections.has('entrypoint')) {
    result.entrypoint = await readRequiredText(
      resolved,
      entrypoint,
      'text/x-typst',
      signal
    )
  }
  if (sections.has('files')) {
    const inventory = await resolved.listFiles({
      limit: MAX_PACKAGE_INSPECTION_FILES,
      maxDepth: MAX_PACKAGE_INSPECTION_DEPTH
    }, signal)
    if (inventory.paths.length > MAX_PACKAGE_INSPECTION_FILES) {
      throw new Error('Package resolver exceeded the file inventory limit')
    }
    const paths = inventory.paths.map((candidate) =>
      normalizePortableRelativePath(candidate, 'Package file'))
    if (new Set(paths).size !== paths.length) {
      throw new Error('Package resolver returned duplicate file paths')
    }
    result.files = {
      paths: paths.sort((left, right) => left.localeCompare(right, 'en')),
      truncated: inventory.truncated
    }
  }
  if (sections.has('source')) {
    result.source = await readRequiredText(
      resolved,
      path!,
      mediaType(path!),
      signal
    )
  }
  signal?.throwIfAborted()
  return result
}

export function requirePackageInspectionRequest(
  request: PackageInspectionRequest
): string | undefined {
  if (
    !request.spec ||
    request.spec.length > MAX_PACKAGE_INSPECTION_SPEC_LENGTH ||
    !Array.isArray(request.include) ||
    request.include.length < 1 ||
    request.include.length > PACKAGE_INSPECTION_SECTIONS.length ||
    new Set(request.include).size !== request.include.length ||
    request.include.some((section) => !PACKAGE_INSPECTION_SECTIONS.includes(section))
  ) {
    throw new Error('Invalid package inspection request')
  }
  const readsSource = request.include.includes('source')
  if (!readsSource && request.path !== undefined) {
    throw new Error('Package source path requires the source section')
  }
  if (readsSource && request.path === undefined) {
    throw new Error('Package source section requires an exact path')
  }
  if (request.path === undefined) return undefined
  if (request.path.length > MAX_PACKAGE_INSPECTION_PATH_LENGTH) {
    throw new Error('Package source path exceeds its length limit')
  }
  return normalizePortableRelativePath(request.path, 'Package source path')
}

async function readDocumentation(
  resolved: ResolvedPackageSource,
  signal?: AbortSignal
): Promise<PackageInspectionText | null> {
  for (const path of DOCUMENTATION_FILE_NAMES) {
    signal?.throwIfAborted()
    const file = await resolved.readFile(
      path,
      MAX_PACKAGE_INSPECTION_TEXT_BYTES,
      signal
    )
    if (file) return packageInspectionText(file, mediaType(path))
  }
  return null
}

async function readRequiredText(
  resolved: ResolvedPackageSource,
  path: string,
  type: PackageInspectionText['mediaType'],
  signal?: AbortSignal
): Promise<PackageInspectionText> {
  signal?.throwIfAborted()
  const file = await resolved.readFile(
    path,
    MAX_PACKAGE_INSPECTION_TEXT_BYTES,
    signal
  )
  if (!file) throw new Error(`Package file is unavailable: ${path}`)
  if (file.path !== path) throw new Error('Package resolver returned the wrong file')
  return packageInspectionText(file, type)
}

function packageInspectionText(
  file: ResolvedPackageFile,
  type: PackageInspectionText['mediaType']
): PackageInspectionText {
  if (
    !Number.isSafeInteger(file.bytes) ||
    file.bytes < file.prefix.byteLength ||
    file.prefix.byteLength > MAX_PACKAGE_INSPECTION_TEXT_BYTES
  ) {
    throw new Error('Package resolver returned invalid file metadata')
  }
  const truncated = file.bytes > file.prefix.byteLength
  let content: string
  try {
    content = new TextDecoder('utf-8', { fatal: true }).decode(
      file.prefix,
      truncated ? { stream: true } : undefined
    )
  } catch {
    throw new Error(`Package file is not valid UTF-8 text: ${file.path}`)
  }
  return {
    path: file.path,
    mediaType: type,
    bytes: file.bytes,
    content,
    truncated
  }
}

function mediaType(path: string): PackageInspectionText['mediaType'] {
  const lower = path.toLocaleLowerCase()
  if (lower.endsWith('.typ')) return 'text/x-typst'
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'text/markdown'
  if (lower.endsWith('.toml')) return 'application/toml'
  return 'text/plain'
}
