import { net } from 'electron'
import { basename } from 'node:path'
import { dataUriToBuffer } from 'data-uri-to-buffer'
import ipaddr from 'ipaddr.js'

import { SUPPORTED_IMAGE_MIME_TYPES } from '@tylina/editor-host/image-types'
import type { WorkspaceRichPasteImageSkipReason } from '@tylina/editor-host/workspace-persistence'

const MAX_IMAGE_BYTES = 32 * 1024 * 1024
const MAX_DATA_URI_CHARACTERS = Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 1024
const MAX_REMOTE_URL_CHARACTERS = 16 * 1024
const MAX_REDIRECTS = 5
const REQUEST_TIMEOUT_MS = 15_000

export interface RichPasteImageFetchResult {
  mimeType: string
  contentsBase64: string
  suggestedName?: string
  byteLength: number
}

export type RichPasteImageFetcher = (url: string) => Promise<RichPasteImageFetchResult>

interface RichPasteImageNetwork {
  fetch(input: string, init: RequestInit): Promise<Response>
  resolveHost(host: string): Promise<{ endpoints: Array<{ address: string }> }>
}

export class RichPasteImageFetchError extends Error {
  readonly reason: WorkspaceRichPasteImageSkipReason

  constructor(reason: WorkspaceRichPasteImageSkipReason, message: string) {
    super(message)
    this.name = 'RichPasteImageFetchError'
    this.reason = reason
  }
}

export function createElectronRichPasteImageFetcher(): RichPasteImageFetcher {
  return createRichPasteImageFetcher({
    fetch: (input, init) => net.fetch(input, {
      ...init,
      bypassCustomProtocolHandlers: true
    }),
    resolveHost: (host) => net.resolveHost(host)
  })
}

export function createRichPasteImageFetcher(
  network: RichPasteImageNetwork
): RichPasteImageFetcher {
  return async (source) => {
    if (source.length > MAX_DATA_URI_CHARACTERS) {
      throw new RichPasteImageFetchError('too-large', 'Rich paste image URL is too large')
    }
    const url = parseImageUrl(source)
    if (url.protocol === 'data:') return readDataImage(url)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new RichPasteImageFetchError(
        'unsupported-protocol',
        `Rich paste image protocol is not supported: ${url.protocol}`
      )
    }
    if (source.length > MAX_REMOTE_URL_CHARACTERS) {
      throw new RichPasteImageFetchError('invalid-url', 'Rich paste image URL is too long')
    }
    return fetchRemoteImage(url, network)
  }
}

function parseImageUrl(source: string): URL {
  try {
    return new URL(source)
  } catch {
    throw new RichPasteImageFetchError('invalid-url', 'Rich paste image URL is invalid')
  }
}

function readDataImage(url: URL): RichPasteImageFetchResult {
  let parsed: ReturnType<typeof dataUriToBuffer>
  try {
    parsed = dataUriToBuffer(url)
  } catch {
    throw new RichPasteImageFetchError('invalid-url', 'Rich paste data image is invalid')
  }
  const contents = Buffer.from(parsed.buffer)
  const mimeType = normalizedImageMimeType(parsed.type)
  assertImageSize(contents.byteLength)
  return {
    mimeType,
    contentsBase64: contents.toString('base64'),
    byteLength: contents.byteLength
  }
}

async function fetchRemoteImage(
  initialUrl: URL,
  network: RichPasteImageNetwork
): Promise<RichPasteImageFetchResult> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  let currentUrl = initialUrl
  try {
    for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
      await assertPublicHost(currentUrl, network)
      let response: Response
      try {
        response = await network.fetch(currentUrl.href, {
          method: 'GET',
          credentials: 'omit',
          redirect: 'manual',
          referrer: '',
          signal: controller.signal
        })
      } catch {
        throw new RichPasteImageFetchError('download-failed', 'Rich paste image download failed')
      }

      if (REDIRECT_STATUSES.has(response.status)) {
        const location = response.headers.get('location')
        if (!location || redirects === MAX_REDIRECTS) {
          throw new RichPasteImageFetchError('download-failed', 'Rich paste image redirect failed')
        }
        const redirected = parseImageUrl(new URL(location, currentUrl).href)
        if (redirected.protocol !== 'http:' && redirected.protocol !== 'https:') {
          throw new RichPasteImageFetchError(
            'unsupported-protocol',
            'Rich paste image redirected to an unsupported protocol'
          )
        }
        currentUrl = redirected
        continue
      }
      if (!response.ok) {
        throw new RichPasteImageFetchError(
          'download-failed',
          `Rich paste image returned HTTP ${response.status}`
        )
      }

      const mimeType = normalizedImageMimeType(response.headers.get('content-type') ?? '')
      const declaredLength = Number(response.headers.get('content-length') ?? 0)
      if (Number.isFinite(declaredLength) && declaredLength > MAX_IMAGE_BYTES) {
        throw new RichPasteImageFetchError('too-large', 'Rich paste image is too large')
      }
      const contents = await readLimitedBody(response)
      const suggestedName = suggestedNameForUrl(currentUrl)
      return {
        mimeType,
        contentsBase64: contents.toString('base64'),
        byteLength: contents.byteLength,
        ...(suggestedName ? { suggestedName } : {})
      }
    }
    throw new RichPasteImageFetchError('download-failed', 'Rich paste image redirect failed')
  } finally {
    clearTimeout(timeout)
  }
}

async function assertPublicHost(url: URL, network: RichPasteImageNetwork): Promise<void> {
  let endpoints: Array<{ address: string }>
  try {
    endpoints = (await network.resolveHost(url.hostname)).endpoints
  } catch {
    throw new RichPasteImageFetchError('download-failed', 'Rich paste image host did not resolve')
  }
  if (
    endpoints.length === 0 ||
    endpoints.some(({ address }) => !isPublicUnicastAddress(address))
  ) {
    throw new RichPasteImageFetchError('private-host', 'Private image hosts are not imported')
  }
}

function isPublicUnicastAddress(address: string): boolean {
  if (!ipaddr.isValid(address)) return false
  return ipaddr.process(address).range() === 'unicast'
}

async function readLimitedBody(response: Response): Promise<Buffer> {
  if (!response.body) {
    throw new RichPasteImageFetchError('download-failed', 'Rich paste image response is empty')
  }
  const reader = response.body.getReader()
  const chunks: Buffer[] = []
  let length = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      if (!value) continue
      length += value.byteLength
      assertImageSize(length)
      chunks.push(Buffer.from(value))
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined)
    if (error instanceof RichPasteImageFetchError) throw error
    throw new RichPasteImageFetchError('download-failed', 'Rich paste image download failed')
  }
  assertImageSize(length)
  return Buffer.concat(chunks, length)
}

function normalizedImageMimeType(value: string): string {
  const mimeType = (value.split(';', 1)[0] ?? '').trim().toLowerCase()
  if (!SUPPORTED_IMAGE_MIME_TYPES.has(mimeType)) {
    throw new RichPasteImageFetchError(
      'unsupported-type',
      `Rich paste image type is not supported: ${mimeType || 'unknown'}`
    )
  }
  return mimeType
}

function assertImageSize(byteLength: number): void {
  if (byteLength <= 0) {
    throw new RichPasteImageFetchError('download-failed', 'Rich paste image is empty')
  }
  if (byteLength > MAX_IMAGE_BYTES) {
    throw new RichPasteImageFetchError('too-large', 'Rich paste image is too large')
  }
}

function suggestedNameForUrl(url: URL): string | undefined {
  try {
    return basename(decodeURIComponent(url.pathname)) || undefined
  } catch {
    return basename(url.pathname) || undefined
  }
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])
