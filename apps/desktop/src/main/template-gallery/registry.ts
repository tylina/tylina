import { createHash } from 'node:crypto'
import {
  createReadStream
} from 'node:fs'
import {
  lstat,
  open,
  readFile,
  readdir,
  realpath
} from 'node:fs/promises'
import {
  extname,
  join,
  posix
} from 'node:path'

import {
  templateCatalogSourceRank,
  type TemplateCatalogPackage
} from '@tylina/editor-host/template-gallery'
import { loadTypstPreviewTemplateCatalog } from './package-index'
import {
  isPathContained,
  normalizePortableRelativePath
} from '@tylina/templates/node/directory-scaffold'
import type {
  ResolveTemplatePackage,
  ResolvedTemplatePackage
} from './package-scaffold'

export type { ResolvedTemplatePackage } from './package-scaffold'

export const DEFAULT_TEMPLATE_CATALOG_TTL_MS = 5 * 60 * 1_000
export const TEMPLATE_INSPECTION_SECTIONS = [
  'documentation',
  'manifest',
  'entrypoint',
  'files',
  'thumbnail'
] as const
export type TemplateInspectionSection =
  (typeof TEMPLATE_INSPECTION_SECTIONS)[number]

const MAX_TEMPLATE_SPEC_LENGTH = 512
const MAX_INSPECTION_TEXT_BYTES = 64 * 1_024
const MAX_INSPECTION_IMAGE_BYTES = 2 * 1_024 * 1_024
const MAX_INSPECTION_FILES = 256
const MAX_INSPECTION_DEPTH = 16
const DOCUMENTATION_FILE_NAMES = [
  'README.md',
  'README.typ',
  'README',
  'theme.md'
] as const

export interface TemplateInspectionRequest {
  spec: string
  include: TemplateInspectionSection[]
}

export interface TemplateInspectionText {
  path: string
  mediaType: 'text/markdown' | 'text/plain' | 'application/toml' | 'text/x-typst'
  bytes: number
  sha256: string
  content: string
  truncated: boolean
}

export interface TemplateInspectionImage {
  path?: string
  url?: string
  mimeType: string
  bytes: number
  sha256: string
  base64: string
}

export interface TemplateInspectionFiles {
  paths: string[]
  truncated: boolean
}

export interface TemplateInspectionSuccess {
  available: true
  template: TemplateCatalogPackage
  documentation?: TemplateInspectionText | null
  manifest?: TemplateInspectionText | null
  entrypoint?: TemplateInspectionText
  files?: TemplateInspectionFiles
  thumbnail?: TemplateInspectionImage | null
}

export interface TemplateInspectionFailure {
  available: false
  spec: string
  error: string
}

export type TemplateInspectionResult =
  | TemplateInspectionSuccess
  | TemplateInspectionFailure

export interface TemplateRegistry {
  loadCatalog(): Promise<TemplateCatalogPackage[]>
  loadBundledCatalog(): Promise<TemplateCatalogPackage[]>
  inspectTemplate(request: TemplateInspectionRequest): Promise<TemplateInspectionResult>
}

export function createTemplateRegistry({
  loadUniverseCatalog = loadTypstPreviewTemplateCatalog,
  loadBundledCatalog = async () => [],
  resolveTemplate,
  loadRemoteThumbnail = fetchTemplateThumbnail,
  now = Date.now,
  catalogTtlMs = DEFAULT_TEMPLATE_CATALOG_TTL_MS
}: {
  loadUniverseCatalog?: () => Promise<TemplateCatalogPackage[]>
  loadBundledCatalog?: () => Promise<TemplateCatalogPackage[]>
  resolveTemplate: ResolveTemplatePackage
  loadRemoteThumbnail?: (url: string) => Promise<TemplateInspectionImage>
  now?: () => number
  catalogTtlMs?: number
}): TemplateRegistry {
  if (!Number.isFinite(catalogTtlMs) || catalogTtlMs < 0) {
    throw new Error('Template catalog cache TTL must be non-negative')
  }
  let cached: { value: TemplateCatalogPackage[]; expiresAt: number } | null = null
  let pending: Promise<TemplateCatalogPackage[]> | null = null

  const loadCatalog = async (): Promise<TemplateCatalogPackage[]> => {
    const timestamp = now()
    if (cached && timestamp < cached.expiresAt) return cached.value
    if (pending) return pending
    pending = loadMergedCatalog({ loadUniverseCatalog, loadBundledCatalog })
      .then((value) => {
        cached = { value, expiresAt: now() + catalogTtlMs }
        return value
      })
      .finally(() => {
        pending = null
      })
    return pending
  }

  return {
    loadCatalog,
    loadBundledCatalog,
    async inspectTemplate(request) {
      requireInspectionRequest(request)
      const template = (await loadCatalog()).find(
        (candidate) => candidate.spec === request.spec
      )
      if (!template) {
        return {
          available: false,
          spec: request.spec,
          error: `Unknown template: ${request.spec}`
        }
      }
      try {
        const resolved = await validateResolvedTemplate(
          await resolveTemplate(template)
        )
        return await inspectResolvedTemplate({
          template,
          resolved,
          sections: new Set(request.include),
          loadRemoteThumbnail
        })
      } catch (error) {
        return {
          available: false,
          spec: request.spec,
          error: formatError(error)
        }
      }
    }
  }
}

export function createTemplatePackageResolver({
  typstUniverse,
  tylinaSlides,
  tylinaScenarios
}: {
  typstUniverse: ResolveTemplatePackage
  tylinaSlides: ResolveTemplatePackage
  tylinaScenarios: ResolveTemplatePackage
}): ResolveTemplatePackage {
  return (template) => {
    switch (template.source) {
      case 'tylina-slides':
        return tylinaSlides(template)
      case 'tylina-scenarios':
        return tylinaScenarios(template)
      case 'typst-universe':
        return typstUniverse(template)
    }
  }
}

async function loadMergedCatalog({
  loadUniverseCatalog,
  loadBundledCatalog
}: {
  loadUniverseCatalog: () => Promise<TemplateCatalogPackage[]>
  loadBundledCatalog: () => Promise<TemplateCatalogPackage[]>
}): Promise<TemplateCatalogPackage[]> {
  const [universeResult, bundledResult] = await Promise.allSettled([
    loadUniverseCatalog(),
    loadBundledCatalog()
  ])
  const universe = universeResult.status === 'fulfilled' ? universeResult.value : []
  const bundled = bundledResult.status === 'fulfilled' ? bundledResult.value : []
  if (universe.length === 0 && bundled.length === 0) {
    if (universeResult.status === 'rejected') throw universeResult.reason
    if (bundledResult.status === 'rejected') throw bundledResult.reason
  }
  const bySpec = new Map<string, TemplateCatalogPackage>()
  for (const template of [...universe, ...bundled]) bySpec.set(template.spec, template)
  return [...bySpec.values()].sort((left, right) =>
    sourceRank(left) - sourceRank(right) ||
    left.name.localeCompare(right.name, 'en') ||
    left.spec.localeCompare(right.spec, 'en')
  )
}

function sourceRank(template: TemplateCatalogPackage): number {
  return templateCatalogSourceRank(template.source)
}

function requireInspectionRequest(request: TemplateInspectionRequest): void {
  if (
    !request.spec ||
    request.spec.length > MAX_TEMPLATE_SPEC_LENGTH ||
    !Array.isArray(request.include) ||
    request.include.length < 1 ||
    request.include.length > TEMPLATE_INSPECTION_SECTIONS.length ||
    new Set(request.include).size !== request.include.length ||
    request.include.some((section) => !TEMPLATE_INSPECTION_SECTIONS.includes(section))
  ) {
    throw new Error('Invalid template inspection request')
  }
}

async function validateResolvedTemplate(
  resolved: ResolvedTemplatePackage
): Promise<ResolvedTemplatePackage> {
  const [packageRootPath, templateRootPath, packageMetadata, templateMetadata] =
    await Promise.all([
      realpath(resolved.packageRootPath),
      realpath(resolved.templateRootPath),
      lstat(resolved.packageRootPath),
      lstat(resolved.templateRootPath)
    ])
  if (
    !packageMetadata.isDirectory() ||
    packageMetadata.isSymbolicLink() ||
    !templateMetadata.isDirectory() ||
    templateMetadata.isSymbolicLink() ||
    !isPathContained(packageRootPath, templateRootPath)
  ) {
    throw new Error('Resolved template is outside its trusted package root')
  }
  return {
    packageRootPath,
    templateRootPath,
    entryPath: normalizePortableRelativePath(
      resolved.entryPath,
      'Template entrypoint'
    ),
    ...(resolved.thumbnailPath
      ? { thumbnailPath: await requireRegularFile(resolved.thumbnailPath) }
      : {})
  }
}

async function inspectResolvedTemplate({
  template,
  resolved,
  sections,
  loadRemoteThumbnail
}: {
  template: TemplateCatalogPackage
  resolved: ResolvedTemplatePackage
  sections: Set<TemplateInspectionSection>
  loadRemoteThumbnail: (url: string) => Promise<TemplateInspectionImage>
}): Promise<TemplateInspectionSuccess> {
  const result: TemplateInspectionSuccess = { available: true, template }
  if (sections.has('documentation')) {
    result.documentation = await readDocumentation(resolved)
  }
  if (sections.has('manifest')) {
    result.manifest = await readOptionalText({
      rootPath: resolved.packageRootPath,
      path: join(resolved.packageRootPath, 'typst.toml'),
      displayPath: 'typst.toml',
      mediaType: 'application/toml'
    })
  }
  if (sections.has('entrypoint')) {
    result.entrypoint = await readRequiredText({
      rootPath: resolved.templateRootPath,
      path: join(
        resolved.templateRootPath,
        ...resolved.entryPath.split(posix.sep)
      ),
      displayPath: resolved.entryPath,
      mediaType: 'text/x-typst'
    })
  }
  if (sections.has('files')) {
    result.files = await listTemplateFiles(resolved.templateRootPath)
  }
  if (sections.has('thumbnail')) {
    result.thumbnail = await readTemplateThumbnail({
      template,
      resolved,
      loadRemoteThumbnail
    })
  }
  return result
}

async function readDocumentation(
  resolved: ResolvedTemplatePackage
): Promise<TemplateInspectionText | null> {
  const candidates = [
    ...DOCUMENTATION_FILE_NAMES.map((name) => ({
      rootPath: resolved.templateRootPath,
      path: join(resolved.templateRootPath, name),
      displayPath: name
    })),
    ...DOCUMENTATION_FILE_NAMES.map((name) => ({
      rootPath: resolved.packageRootPath,
      path: join(resolved.packageRootPath, name),
      displayPath: name
    }))
  ]
  const seen = new Set<string>()
  for (const candidate of candidates) {
    if (seen.has(candidate.path)) continue
    seen.add(candidate.path)
    const document = await readOptionalText({
      ...candidate,
      mediaType: candidate.displayPath.endsWith('.typ')
        ? 'text/x-typst'
        : candidate.displayPath.endsWith('.md')
          ? 'text/markdown'
          : 'text/plain'
    })
    if (document) return document
  }
  return null
}

async function readOptionalText(
  options: Parameters<typeof readRequiredText>[0]
): Promise<TemplateInspectionText | null> {
  try {
    return await readRequiredText(options)
  } catch (error) {
    if (isMissingPathError(error)) return null
    throw error
  }
}

async function readRequiredText({
  rootPath,
  path,
  displayPath,
  mediaType
}: {
  rootPath: string
  path: string
  displayPath: string
  mediaType: TemplateInspectionText['mediaType']
}): Promise<TemplateInspectionText> {
  const canonicalPath = await requireOwnedRegularFile(rootPath, path)
  const metadata = await lstat(canonicalPath)
  const prefixBytes = await readFilePrefix(canonicalPath, MAX_INSPECTION_TEXT_BYTES)
  return {
    path: displayPath,
    mediaType,
    bytes: metadata.size,
    sha256: await hashFile(canonicalPath),
    content: decodeUtf8Prefix(prefixBytes),
    truncated: metadata.size > prefixBytes.length
  }
}

async function readTemplateThumbnail({
  template,
  resolved,
  loadRemoteThumbnail
}: {
  template: TemplateCatalogPackage
  resolved: ResolvedTemplatePackage
  loadRemoteThumbnail: (url: string) => Promise<TemplateInspectionImage>
}): Promise<TemplateInspectionImage | null> {
  const localCandidate = resolved.thumbnailPath ?? (
    template.template.thumbnail
      ? join(
          resolved.templateRootPath,
          ...normalizePortableRelativePath(
            template.template.thumbnail,
            'Template thumbnail'
          ).split(posix.sep)
        )
      : null
  )
  if (localCandidate) {
    try {
      return await readLocalThumbnail({
        rootPath: resolved.thumbnailPath
          ? undefined
          : resolved.templateRootPath,
        path: localCandidate,
        displayPath: template.template.thumbnail ?? undefined
      })
    } catch (error) {
      if (!isMissingPathError(error)) throw error
    }
  }
  return template.thumbnailUrl
    ? loadRemoteThumbnail(requireOfficialThumbnailUrl(template.thumbnailUrl))
    : null
}

async function readLocalThumbnail({
  rootPath,
  path,
  displayPath
}: {
  rootPath?: string
  path: string
  displayPath?: string
}): Promise<TemplateInspectionImage> {
  const canonicalPath = rootPath
    ? await requireOwnedRegularFile(rootPath, path)
    : await requireRegularFile(path)
  const metadata = await lstat(canonicalPath)
  if (metadata.size > MAX_INSPECTION_IMAGE_BYTES) {
    throw new Error('Template thumbnail exceeds the inspection byte budget')
  }
  const bytes = await readFile(canonicalPath)
  return {
    ...(displayPath ? { path: displayPath } : {}),
    mimeType: thumbnailMediaType(canonicalPath),
    bytes: bytes.length,
    sha256: sha256(bytes),
    base64: bytes.toString('base64')
  }
}

async function fetchTemplateThumbnail(urlValue: string): Promise<TemplateInspectionImage> {
  const url = requireOfficialThumbnailUrl(urlValue)
  const response = await fetch(url, { redirect: 'error' })
  if (!response.ok || !response.body) {
    throw new Error(`Template thumbnail request failed with status ${response.status}`)
  }
  const finalUrl = requireOfficialThumbnailUrl(response.url)
  const mimeType = normalizeImageMediaType(response.headers.get('content-type'))
  const bytes = await readBoundedResponse(response, MAX_INSPECTION_IMAGE_BYTES)
  return {
    url: finalUrl,
    mimeType,
    bytes: bytes.length,
    sha256: sha256(bytes),
    base64: bytes.toString('base64')
  }
}

function requireOfficialThumbnailUrl(value: string): string {
  const url = new URL(value)
  if (
    url.protocol !== 'https:' ||
    url.hostname !== 'packages.typst.org' ||
    !url.pathname.startsWith('/preview/thumbnails/') ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error('Template thumbnail URL is not an official preview asset')
  }
  return url.toString()
}

async function readBoundedResponse(response: Response, maximumBytes: number): Promise<Buffer> {
  const declaredLength = Number(response.headers.get('content-length'))
  if (Number.isFinite(declaredLength) && declaredLength > maximumBytes) {
    throw new Error('Template thumbnail exceeds the inspection byte budget')
  }
  const chunks: Buffer[] = []
  let length = 0
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    const bytes = Buffer.from(chunk)
    length += bytes.length
    if (length > maximumBytes) {
      throw new Error('Template thumbnail exceeds the inspection byte budget')
    }
    chunks.push(bytes)
  }
  return Buffer.concat(chunks)
}

async function listTemplateFiles(rootPath: string): Promise<TemplateInspectionFiles> {
  const paths: string[] = []
  let truncated = false
  const visit = async (segments: string[]): Promise<void> => {
    if (segments.length > MAX_INSPECTION_DEPTH) {
      truncated = true
      return
    }
    const entries = await readdir(join(rootPath, ...segments), { withFileTypes: true })
    entries.sort((left, right) => left.name.localeCompare(right.name, 'en'))
    for (const entry of entries) {
      if (paths.length >= MAX_INSPECTION_FILES) {
        truncated = true
        return
      }
      const next = [...segments, entry.name]
      if (entry.isDirectory()) {
        await visit(next)
      } else if (entry.isFile()) {
        paths.push(next.join(posix.sep))
      } else {
        throw new Error(`Template contains an unsupported filesystem entry: ${entry.name}`)
      }
    }
  }
  await visit([])
  return { paths, truncated }
}

async function requireOwnedRegularFile(rootPath: string, path: string): Promise<string> {
  const [canonicalRoot, canonicalPath] = await Promise.all([
    realpath(rootPath),
    requireRegularFile(path)
  ])
  if (!isPathContained(canonicalRoot, canonicalPath)) {
    throw new Error('Template inspection path escapes its trusted root')
  }
  return canonicalPath
}

async function requireRegularFile(path: string): Promise<string> {
  const [canonicalPath, metadata] = await Promise.all([realpath(path), lstat(path)])
  if (!metadata.isFile() || metadata.isSymbolicLink()) {
    throw new Error('Template inspection path is not a regular file')
  }
  return canonicalPath
}

async function readFilePrefix(path: string, maximumBytes: number): Promise<Buffer> {
  const file = await open(path, 'r')
  try {
    const bytes = Buffer.allocUnsafe(maximumBytes)
    const { bytesRead } = await file.read(bytes, 0, maximumBytes, 0)
    return bytes.subarray(0, bytesRead)
  } finally {
    await file.close()
  }
}

function decodeUtf8Prefix(bytes: Buffer): string {
  let end = bytes.length
  while (end > Math.max(0, bytes.length - 4)) {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, end))
    } catch {
      end -= 1
    }
  }
  throw new Error('Template inspection text is not valid UTF-8')
}

function hashFile(path: string): Promise<string> {
  return new Promise((resolveHash, rejectHash) => {
    const hash = createHash('sha256')
    const stream = createReadStream(path)
    stream.on('error', rejectHash)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('end', () => resolveHash(hash.digest('hex')))
  })
}

function thumbnailMediaType(path: string): string {
  const extension = extname(path).toLocaleLowerCase('en')
  if (extension === '.png') return 'image/png'
  if (extension === '.webp') return 'image/webp'
  if (extension === '.jpg' || extension === '.jpeg') return 'image/jpeg'
  if (extension === '.gif') return 'image/gif'
  if (extension === '.svg') return 'image/svg+xml'
  throw new Error(`Unsupported template thumbnail type: ${extension || 'none'}`)
}

function normalizeImageMediaType(value: string | null): string {
  const mediaType = value?.split(';', 1)[0]?.trim().toLocaleLowerCase('en')
  if (
    mediaType === 'image/png' ||
    mediaType === 'image/webp' ||
    mediaType === 'image/jpeg' ||
    mediaType === 'image/gif'
  ) return mediaType
  throw new Error(`Unsupported template thumbnail media type: ${mediaType || 'missing'}`)
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function isMissingPathError(error: unknown): boolean {
  return error instanceof Error &&
    'code' in error &&
    (error as NodeJS.ErrnoException).code === 'ENOENT'
}

function formatError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message.slice(0, 2_048)
}
