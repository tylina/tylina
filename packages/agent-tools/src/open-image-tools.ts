import { encodeBase64 } from '@tylina/editor-host/base64'
import { createWorkspacePathExtension } from '@tylina/editor-host/workspace-path'
import { isCanonicalVirtualWorkspaceRelativePath } from '@tylina/editor-host/virtual-workspace-path'
import type { WorkspaceFileCommandHandler } from '@tylina/editor-host/workspace-file-commands'

export const TYLINA_OPEN_IMAGE_LICENSE_POLICIES = [
  'public-domain',
  'adaptable'
] as const
export type TylinaOpenImageLicensePolicy =
  (typeof TYLINA_OPEN_IMAGE_LICENSE_POLICIES)[number]
export const TYLINA_OPEN_IMAGE_ASPECT_RATIOS = [
  'square',
  'tall',
  'wide'
] as const
export type TylinaOpenImageAspectRatio =
  (typeof TYLINA_OPEN_IMAGE_ASPECT_RATIOS)[number]

const OPENVERSE_API_ROOT = 'https://api.openverse.org/v1/images/'
export const OPENVERSE_SOURCE_URL = 'https://openverse.org/'
export const DEFAULT_MCP_OPEN_IMAGE_LIMIT = 8
export const MAX_MCP_OPEN_IMAGE_LIMIT = 20
export const MAX_MCP_OPEN_IMAGE_QUERY_LENGTH = 200
export const MAX_MCP_OPEN_IMAGE_PAGE = 50
export const MAX_MCP_OPEN_IMAGE_BYTES = 2 * 1024 * 1024
const MAX_OPENVERSE_JSON_BYTES = 2 * 1024 * 1024
const MAX_TEXT_FIELD_LENGTH = 2_048
const MAX_ATTRIBUTION_LENGTH = 4_096
const REQUEST_TIMEOUT_MS = 15_000
const SEARCH_CACHE_TTL_MS = 5 * 60 * 1_000
const MAX_SEARCH_CACHE_ENTRIES = 32
const SHA256_PATTERN = /^[a-f0-9]{64}$/u
const UUID_PATTERN = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u
const RASTER_EXTENSIONS = 'jpg,jpeg,png,webp'

const POLICY_LICENSES = {
  'public-domain': ['cc0', 'pdm'],
  adaptable: ['cc0', 'pdm', 'by', 'by-sa']
} as const satisfies Record<TylinaOpenImageLicensePolicy, readonly string[]>

export interface TylinaMcpOpenImageCandidate {
  id: string
  title: string
  creator?: string
  creatorUrl?: string
  sourcePageUrl: string
  license: {
    code: string
    version?: string
    url?: string
  }
  attribution: string
  provider?: string
  source?: string
  category?: string
  fileType?: 'jpg' | 'png' | 'webp'
  width?: number
  height?: number
  metadataSha256: string
  previewUrl: string
}

export interface TylinaMcpOpenImageSearchRequest {
  query: string
  licensePolicy: TylinaOpenImageLicensePolicy
  aspectRatio?: TylinaOpenImageAspectRatio
  page: number
  limit: number
}

export type TylinaMcpOpenImageSearchResult = {
  available: true
  source: 'openverse'
  sourceUrl: string
  query: string
  licensePolicy: TylinaOpenImageLicensePolicy
  licenseReviewRequired: true
  page: number
  pageCount: number
  matchedCount: number
  returnedCount: number
  omittedCount: number
  results: TylinaMcpOpenImageCandidate[]
} | {
  available: false
  source: 'openverse'
  sourceUrl: string
  error: string
}

export interface TylinaMcpOpenImageImportRequest {
  id: string
  expectedMetadataSha256: string
  licensePolicy: TylinaOpenImageLicensePolicy
  destination: string
  expectedDestinationSha256: string | null
}

export interface TylinaMcpOpenImageImportResult {
  status: 'written'
  source: 'openverse'
  sourceUrl: string
  id: string
  destination: string
  metadataSha256: string
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp'
  bytes: number
  imageSha256: string
  attribution: string
  sourcePageUrl: string
  license: TylinaMcpOpenImageCandidate['license']
  licenseReviewRequired: true
  write: Record<string, unknown>
}

export interface TylinaMcpOpenImageToolMethods {
  searchImages(
    request: TylinaMcpOpenImageSearchRequest,
    signal?: AbortSignal
  ): Promise<TylinaMcpOpenImageSearchResult>
  importImage(
    request: TylinaMcpOpenImageImportRequest,
    signal?: AbortSignal
  ): Promise<TylinaMcpOpenImageImportResult>
}

export function createTylinaMcpOpenImageToolMethods({
  request = (...args) => fetch(...args),
  sha256,
  fileCommand
}: {
  request?: typeof fetch
  sha256(value: string | Uint8Array<ArrayBuffer>): string | Promise<string>
  fileCommand?: WorkspaceFileCommandHandler
}): TylinaMcpOpenImageToolMethods {
  const searchCache = new Map<string, {
    expiresAt: number
    result: Extract<TylinaMcpOpenImageSearchResult, { available: true }>
  }>()
  return {
    async searchImages(input, signal) {
      try {
        signal?.throwIfAborted()
        const query = input.query.trim()
        if (!query || query.length > MAX_MCP_OPEN_IMAGE_QUERY_LENGTH) {
          throw new Error('Open image queries must contain 1–200 characters')
        }
        requireSearchOptions(input)
        const cacheKey = JSON.stringify({
          query,
          licensePolicy: input.licensePolicy,
          aspectRatio: input.aspectRatio ?? null,
          page: input.page,
          limit: input.limit
        })
        const cached = searchCache.get(cacheKey)
        if (cached && cached.expiresAt > Date.now()) {
          return structuredClone(cached.result)
        }
        if (cached) searchCache.delete(cacheKey)
        const url = new URL(OPENVERSE_API_ROOT)
        url.searchParams.set('q', query)
        url.searchParams.set('license', POLICY_LICENSES[input.licensePolicy].join(','))
        url.searchParams.set('extension', RASTER_EXTENSIONS)
        url.searchParams.set('mature', 'false')
        if (input.aspectRatio) url.searchParams.set('aspect_ratio', input.aspectRatio)
        url.searchParams.set('page', String(input.page))
        url.searchParams.set('page_size', String(input.limit))
        const payload = await fetchOpenverseJson(request, url.href, signal)
        const root = record(payload)
        if (!root || !Array.isArray(root.results)) {
          throw new Error('Openverse returned an invalid image search response')
        }
        if (Array.isArray(root.warnings) && root.warnings.length > 0) {
          throw new Error('Openverse returned an unstable partially valid search response')
        }
        const candidates = await Promise.all(root.results.slice(0, input.limit).map(async (value) => {
          const metadata = normalizeCandidate(value, input.licensePolicy)
          if (!metadata) return null
          return {
            ...metadata,
            metadataSha256: await sha256(JSON.stringify(metadata)),
            previewUrl: openverseThumbnailUrl(metadata.id)
          }
        }))
        signal?.throwIfAborted()
        const results = candidates.filter((value): value is TylinaMcpOpenImageCandidate => value !== null)
        const result = {
          available: true,
          source: 'openverse',
          sourceUrl: OPENVERSE_SOURCE_URL,
          query,
          licensePolicy: input.licensePolicy,
          licenseReviewRequired: true,
          page: boundedNonNegativeInteger(root.page, input.page),
          pageCount: boundedNonNegativeInteger(root.page_count, 0),
          matchedCount: boundedNonNegativeInteger(root.result_count, results.length),
          returnedCount: results.length,
          omittedCount: candidates.length - results.length,
          results
        } as const
        if (searchCache.size >= MAX_SEARCH_CACHE_ENTRIES) {
          const oldest = searchCache.keys().next().value
          if (oldest !== undefined) searchCache.delete(oldest)
        }
        searchCache.set(cacheKey, {
          expiresAt: Date.now() + SEARCH_CACHE_TTL_MS,
          result
        })
        return structuredClone(result)
      } catch (error) {
        signal?.throwIfAborted()
        return {
          available: false,
          source: 'openverse',
          sourceUrl: OPENVERSE_SOURCE_URL,
          error: boundedText(error instanceof Error ? error.message : String(error), MAX_TEXT_FIELD_LENGTH)
        }
      }
    },

    async importImage(input, signal) {
      signal?.throwIfAborted()
      if (!fileCommand) {
        throw new Error('Open image import is unavailable because this host cannot publish workspace resources')
      }
      requireUuid(input.id)
      requireLicensePolicy(input.licensePolicy)
      requireSha256(input.expectedMetadataSha256, 'metadata')
      if (input.expectedDestinationSha256 !== null) {
        requireSha256(input.expectedDestinationSha256, 'destination')
      }
      if (!isCanonicalVirtualWorkspaceRelativePath(input.destination)) {
        throw new Error('Use a canonical workspace-relative image destination')
      }
      const requestedExtension = createWorkspacePathExtension(input.destination).toLowerCase()
      if (!['.png', '.jpg', '.jpeg', '.webp'].includes(requestedExtension)) {
        throw new Error('The image destination must end in .png, .jpg, .jpeg, or .webp')
      }
      const detail = await fetchOpenverseJson(
        request,
        openverseDetailUrl(input.id),
        signal
      )
      const license = string(record(detail)?.license)?.toLowerCase()
      if (!license || !licenseAllowed(input.licensePolicy, license)) {
        throw new Error('The selected image no longer satisfies the requested license policy')
      }
      const metadata = normalizeCandidate(detail, input.licensePolicy)
      if (!metadata || metadata.id !== input.id) {
        throw new Error('Openverse returned invalid metadata for the selected image')
      }
      const metadataSha256 = await sha256(JSON.stringify(metadata))
      if (metadataSha256 !== input.expectedMetadataSha256) {
        throw new Error('The selected image metadata changed. Search again and review its current license and attribution.')
      }
      const { bytes, mimeType } = await fetchOpenverseRaster(
        request,
        openverseThumbnailUrl(input.id),
        signal
      )
      assertDestinationExtension(input.destination, mimeType)
      const imageSha256 = await sha256(bytes)
      signal?.throwIfAborted()
      const write = await fileCommand({
        kind: 'file-command',
        tool: 'tylina_write_resource',
        args: {
          file: input.destination,
          contentsBase64: encodeBase64(bytes),
          expectedSha256: input.expectedDestinationSha256,
          resourceKind: 'image'
        }
      }, signal)
      return {
        status: 'written',
        source: 'openverse',
        sourceUrl: OPENVERSE_SOURCE_URL,
        id: input.id,
        destination: input.destination,
        metadataSha256,
        mimeType,
        bytes: bytes.byteLength,
        imageSha256,
        attribution: metadata.attribution,
        sourcePageUrl: metadata.sourcePageUrl,
        license: metadata.license,
        licenseReviewRequired: true,
        write
      }
    }
  }
}

type CandidateMetadata = Omit<TylinaMcpOpenImageCandidate,
  'metadataSha256' | 'previewUrl'>

function normalizeCandidate(
  value: unknown,
  policy: TylinaOpenImageLicensePolicy
): CandidateMetadata | null {
  const item = record(value)
  if (!item) return null
  const id = string(item.id)?.toLowerCase()
  const licenseCode = string(item.license)?.toLowerCase()
  const sourcePageUrl = externalUrl(item.foreign_landing_url)
  const attribution = boundedOptionalText(item.attribution, MAX_ATTRIBUTION_LENGTH)
  const fileType = normalizedFileType(item.filetype)
  if (!id || !UUID_PATTERN.test(id) || !licenseCode ||
      !licenseAllowed(policy, licenseCode) || item.mature !== false ||
      !sourcePageUrl || !attribution) {
    return null
  }
  const title = boundedOptionalText(item.title, MAX_TEXT_FIELD_LENGTH) ?? 'Untitled'
  const creator = boundedOptionalText(item.creator, MAX_TEXT_FIELD_LENGTH)
  const creatorUrl = externalUrl(item.creator_url)
  const licenseUrl = externalUrl(item.license_url)
  const licenseVersion = boundedOptionalText(item.license_version, 64)
  const provider = boundedOptionalText(item.provider, 128)
  const source = boundedOptionalText(item.source, 128)
  const category = boundedOptionalText(item.category, 128)
  const width = positiveInteger(item.width)
  const height = positiveInteger(item.height)
  return {
    id,
    title,
    ...(creator ? { creator } : {}),
    ...(creatorUrl ? { creatorUrl } : {}),
    sourcePageUrl,
    license: {
      code: licenseCode,
      ...(licenseVersion ? { version: licenseVersion } : {}),
      ...(licenseUrl ? { url: licenseUrl } : {})
    },
    attribution,
    ...(provider ? { provider } : {}),
    ...(source ? { source } : {}),
    ...(category ? { category } : {}),
    ...(fileType ? { fileType } : {}),
    ...(width ? { width } : {}),
    ...(height ? { height } : {})
  }
}

async function fetchOpenverseJson(
  request: typeof fetch,
  url: string,
  signal?: AbortSignal
): Promise<unknown> {
  const response = await fetchOpenverse(request, url, 'application/json', signal)
  if (!response.ok) throw openverseHttpError(response.status)
  const contentType = response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
  if (contentType && contentType !== 'application/json') {
    throw new Error('Openverse returned a non-JSON metadata response')
  }
  const text = await readBoundedBody(response, MAX_OPENVERSE_JSON_BYTES)
  try {
    return JSON.parse(new TextDecoder().decode(text)) as unknown
  } catch {
    throw new Error('Openverse returned invalid JSON')
  }
}

async function fetchOpenverseRaster(
  request: typeof fetch,
  url: string,
  signal?: AbortSignal
): Promise<{
  bytes: Uint8Array<ArrayBuffer>
  mimeType: TylinaMcpOpenImageImportResult['mimeType']
}> {
  const response = await fetchOpenverse(request, url, 'image/png,image/jpeg,image/webp', signal)
  if (!response.ok) throw openverseHttpError(response.status)
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > MAX_MCP_OPEN_IMAGE_BYTES) {
    throw new Error('The Openverse preview exceeds the 2 MiB import limit')
  }
  const bytes = await readBoundedBody(response, MAX_MCP_OPEN_IMAGE_BYTES)
  const headerMime = normalizedImageMimeType(response.headers.get('content-type'))
  const detectedMime = detectRasterMimeType(bytes)
  if (!headerMime || !detectedMime || headerMime !== detectedMime) {
    throw new Error('The Openverse preview bytes do not match its declared image type')
  }
  return { bytes, mimeType: detectedMime }
}

async function fetchOpenverse(
  request: typeof fetch,
  url: string,
  accept: string,
  signal?: AbortSignal
): Promise<Response> {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  const operation = signal ? AbortSignal.any([signal, timeout]) : timeout
  try {
    return await request(url, {
      headers: { Accept: accept },
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      referrer: '',
      signal: operation
    })
  } catch (error) {
    signal?.throwIfAborted()
    if (timeout.aborted) throw new Error('Openverse request timed out')
    throw new Error('Openverse is unavailable', { cause: error })
  }
}

async function readBoundedBody(
  response: Response,
  limit: number
): Promise<Uint8Array<ArrayBuffer>> {
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > limit) {
    throw new Error('Openverse response is unexpectedly large')
  }
  if (!response.body) {
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (!bytes.byteLength || bytes.byteLength > limit) {
      throw new Error('Openverse response is empty or unexpectedly large')
    }
    return bytes
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array<ArrayBuffer>[] = []
  let length = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      length += value.byteLength
      if (length > limit) {
        await reader.cancel().catch(() => undefined)
        throw new Error('Openverse response is unexpectedly large')
      }
      chunks.push(value.slice())
    }
  } finally {
    reader.releaseLock()
  }
  if (!length) throw new Error('Openverse response is empty')
  const result = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) {
    result.set(chunk, offset)
    offset += chunk.byteLength
  }
  return result
}

function openverseDetailUrl(id: string): string {
  return `${OPENVERSE_API_ROOT}${id}/`
}

function openverseThumbnailUrl(id: string): string {
  return `${OPENVERSE_API_ROOT}${id}/thumb/`
}

function openverseHttpError(status: number): Error {
  if (status === 404 || status === 424) {
    return new Error('The selected Openverse image or preview is unavailable')
  }
  if (status === 429) {
    return new Error('Openverse rate limited this client; wait before trying again')
  }
  return new Error(`Openverse returned HTTP ${status}`)
}

function requireSearchOptions(input: TylinaMcpOpenImageSearchRequest): void {
  requireLicensePolicy(input.licensePolicy)
  if (input.aspectRatio !== undefined &&
      !TYLINA_OPEN_IMAGE_ASPECT_RATIOS.includes(input.aspectRatio)) {
    throw new Error('The Openverse aspect ratio is invalid')
  }
  if (!Number.isSafeInteger(input.page) || input.page < 1 ||
      input.page > MAX_MCP_OPEN_IMAGE_PAGE) {
    throw new Error(`Openverse result pages must be between 1 and ${MAX_MCP_OPEN_IMAGE_PAGE}`)
  }
  if (!Number.isSafeInteger(input.limit) || input.limit < 1 ||
      input.limit > MAX_MCP_OPEN_IMAGE_LIMIT) {
    throw new Error(`Openverse result limits must be between 1 and ${MAX_MCP_OPEN_IMAGE_LIMIT}`)
  }
}

function requireLicensePolicy(value: TylinaOpenImageLicensePolicy): void {
  if (!TYLINA_OPEN_IMAGE_LICENSE_POLICIES.includes(value)) {
    throw new Error('The Openverse license policy is invalid')
  }
}

function licenseAllowed(
  policy: TylinaOpenImageLicensePolicy,
  license: string
): boolean {
  return (POLICY_LICENSES[policy] as readonly string[]).includes(license)
}

function normalizedFileType(value: unknown): CandidateMetadata['fileType'] | null {
  const type = string(value)?.toLowerCase().replace(/^\./u, '')
  if (type === 'jpeg') return 'jpg'
  return type === 'jpg' || type === 'png' || type === 'webp' ? type : null
}

function normalizedImageMimeType(value: string | null): TylinaMcpOpenImageImportResult['mimeType'] | null {
  const type = value?.split(';', 1)[0]?.trim().toLowerCase()
  return type === 'image/jpeg' || type === 'image/png' || type === 'image/webp'
    ? type
    : null
}

function detectRasterMimeType(bytes: Uint8Array): TylinaMcpOpenImageImportResult['mimeType'] | null {
  if (bytes.length >= 8 &&
      bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
      bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) {
    return 'image/png'
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg'
  }
  if (bytes.length >= 12 &&
      bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
    return 'image/webp'
  }
  return null
}

function assertDestinationExtension(
  destination: string,
  mimeType: TylinaMcpOpenImageImportResult['mimeType']
): void {
  const extension = createWorkspacePathExtension(destination).toLowerCase()
  const valid = mimeType === 'image/png'
    ? extension === '.png'
    : mimeType === 'image/jpeg'
      ? extension === '.jpg' || extension === '.jpeg'
      : extension === '.webp'
  if (!valid) {
    throw new Error(`The destination extension does not match the downloaded ${mimeType} preview`)
  }
}

function requireUuid(value: string): void {
  if (!UUID_PATTERN.test(value)) throw new Error('The Openverse image id is invalid')
}

function requireSha256(value: string, owner: string): void {
  if (!SHA256_PATTERN.test(value)) {
    throw new Error(`The expected ${owner} SHA-256 is invalid`)
  }
}

function externalUrl(value: unknown): string | undefined {
  const text = string(value)
  if (!text || text.length > 4_096) return undefined
  try {
    const url = new URL(text)
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') ||
        url.username || url.password) return undefined
    return url.href
  } catch {
    return undefined
  }
}

function boundedOptionalText(value: unknown, limit: number): string | undefined {
  const text = string(value)?.trim()
  return text ? boundedText(text, limit) : undefined
}

function boundedText(value: string, limit: number): string {
  return value.length <= limit ? value : value.slice(0, limit)
}

function positiveInteger(value: unknown): number | undefined {
  return Number.isSafeInteger(value) && (value as number) > 0
    ? value as number
    : undefined
}

function boundedNonNegativeInteger(value: unknown, fallback: number): number {
  return Number.isSafeInteger(value) && (value as number) >= 0
    ? Math.min(value as number, Number.MAX_SAFE_INTEGER)
    : fallback
}

function string(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}
