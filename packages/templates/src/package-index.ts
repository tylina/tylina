import { TYPST_PREVIEW_PACKAGE_INDEX_URL } from './catalog'
import {
  createTypstPackageCatalog,
  type TypstPackageCatalogEntry
} from './package-catalog'

const MAX_PACKAGE_INDEX_BYTES = 16 * 1024 * 1024

export { TYPST_PREVIEW_PACKAGE_INDEX_URL } from './catalog'

export async function fetchTypstPreviewPackageIndex(
  fetchIndex: typeof fetch = fetch,
  signal?: AbortSignal
): Promise<unknown[]> {
  signal?.throwIfAborted()
  const response = signal
    ? await fetchIndex(TYPST_PREVIEW_PACKAGE_INDEX_URL, { signal })
    : await fetchIndex(TYPST_PREVIEW_PACKAGE_INDEX_URL)
  if (!response.ok) {
    throw new Error(`Failed to fetch Typst package index: ${response.status}`)
  }
  const text = await readBoundedText(response, MAX_PACKAGE_INDEX_BYTES, signal)
  const value: unknown = JSON.parse(text)
  return Array.isArray(value) ? value : []
}

export async function loadTypstPreviewPackageCatalog(
  fetchIndex: typeof fetch = fetch,
  signal?: AbortSignal
): Promise<TypstPackageCatalogEntry[]> {
  return createTypstPackageCatalog(
    await fetchTypstPreviewPackageIndex(fetchIndex, signal)
  )
}

async function readBoundedText(
  response: Response,
  maximumBytes: number,
  signal?: AbortSignal
): Promise<string> {
  const declaredLength = Number(response.headers.get('content-length'))
  if (
    response.headers.has('content-length') &&
    Number.isFinite(declaredLength) &&
    declaredLength > maximumBytes
  ) {
    await response.body?.cancel()
    throw new Error('Typst package index exceeds its byte budget')
  }
  if (!response.body) throw new Error('Typst package index response has no body')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let length = 0
  let text = ''
  try {
    while (true) {
      signal?.throwIfAborted()
      const { done, value } = await reader.read()
      if (done) break
      length += value.byteLength
      if (length > maximumBytes) {
        await reader.cancel()
        throw new Error('Typst package index exceeds its byte budget')
      }
      text += decoder.decode(value, { stream: true })
    }
    text += decoder.decode()
    return text
  } finally {
    reader.releaseLock()
  }
}
