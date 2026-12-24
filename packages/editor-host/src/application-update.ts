export const APPLICATION_UPDATE_MANIFEST_URL =
  'https://tylina.github.io/updates/stable.json'

export const APPLICATION_UPDATE_CHANNELS = {
  check: 'tylina:application-update:check',
  skip: 'tylina:application-update:skip',
  available: 'tylina:application-update:available'
} as const

export interface ApplicationUpdateRelease {
  version: string
  downloadUrl: string
  releaseNotesUrl: string
  highlights: {
    en: string[]
    'zh-CN': string[]
  }
}

export type ApplicationUpdateCheckResult =
  | { status: 'available'; release: ApplicationUpdateRelease }
  | { status: 'up-to-date' }
  | { status: 'error' }

export interface ApplicationUpdateApi {
  check(): Promise<ApplicationUpdateCheckResult>
  skip(version: string): Promise<void>
  onAvailable(handler: (release: ApplicationUpdateRelease) => void): () => void
}

export function normalizeApplicationUpdateRelease(
  value: unknown
): ApplicationUpdateRelease | null {
  if (!isRecord(value)) return null
  const version = normalizeReleaseVersion(value.version)
  const downloadUrl = normalizeOfficialDownloadUrl(value.downloadUrl)
  const releaseNotesUrl = normalizeOfficialReleaseNotesUrl(
    value.releaseNotesUrl
  )
  const highlights = normalizeApplicationUpdateHighlights(value.highlights)
  return version && downloadUrl && releaseNotesUrl && highlights
    ? { version, downloadUrl, releaseNotesUrl, highlights }
    : null
}

export function normalizeApplicationUpdateCheckResult(
  value: unknown
): ApplicationUpdateCheckResult | null {
  if (!isRecord(value)) return null
  if (value.status === 'up-to-date' || value.status === 'error') {
    return { status: value.status }
  }
  if (value.status !== 'available') return null
  const release = normalizeApplicationUpdateRelease(value.release)
  return release ? { status: 'available', release } : null
}

export function normalizeReleaseVersion(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length > 0 && trimmed.length <= 64 ? trimmed : null
}

function normalizeOfficialDownloadUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    return url.origin === 'https://tylina.github.io' &&
      url.pathname === '/download/' &&
      url.search === '' &&
      url.hash === ''
      ? url.href
      : null
  } catch {
    return null
  }
}

export function normalizeOfficialReleaseNotesUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    return url.origin === 'https://github.com' &&
      (url.pathname.startsWith('/tylina/tylina/releases/') ||
        url.pathname.startsWith('/tylina/tylina-issues/releases/')) &&
      url.search === '' &&
      url.hash === ''
      ? url.href
      : null
  } catch {
    return null
  }
}

function normalizeApplicationUpdateHighlights(
  value: unknown
): ApplicationUpdateRelease['highlights'] | null {
  if (!isRecord(value)) return null
  const en = normalizeHighlightList(value.en)
  const zh = normalizeHighlightList(value['zh-CN'])
  return en && zh ? { en, 'zh-CN': zh } : null
}

function normalizeHighlightList(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > 5) return null
  const highlights = value.map((item) =>
    typeof item === 'string' ? item.trim() : ''
  )
  return highlights.every((item) => item.length > 0 && item.length <= 180)
    ? highlights
    : null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
