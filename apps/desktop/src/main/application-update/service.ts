import semver from 'semver'
import { normalizeOfficialReleaseNotesUrl } from '@tylina/editor-host/application-update'

import type {
  ApplicationUpdateCheckResult,
  ApplicationUpdateRelease
} from '@tylina/editor-host/application-update'
import type {
  ApplicationUpdatePreferenceStore
} from './preferences'

const MAX_MANIFEST_BYTES = 32 * 1024

export interface ApplicationUpdateManifest {
  schemaVersion: 1
  channel: 'stable'
  version: string
  downloadUrl: string
  releaseNotesUrl: string
  highlights: {
    en: string[]
    'zh-CN': string[]
  }
}

export interface ApplicationUpdateService {
  checkManually(): Promise<ApplicationUpdateCheckResult>
  checkAutomatically(): Promise<ApplicationUpdateRelease | null>
  skip(version: string): Promise<void>
}

export function createApplicationUpdateService({
  currentVersion,
  preferences,
  loadManifest
}: {
  currentVersion: string
  preferences: ApplicationUpdatePreferenceStore
  loadManifest(): Promise<unknown>
}): ApplicationUpdateService {
  let inFlightManifest: Promise<ApplicationUpdateManifest> | null = null

  const loadRelease = async (): Promise<ApplicationUpdateRelease | null> => {
    const manifestPromise = inFlightManifest ?? loadManifest()
      .then(normalizeApplicationUpdateManifest)
      .then((manifest) => {
        if (!manifest) throw new Error('Invalid application update manifest')
        return manifest
      })
    inFlightManifest = manifestPromise
    try {
      const manifest = await manifestPromise
      if (!semver.valid(currentVersion) || !semver.valid(manifest.version)) {
        throw new Error('Invalid application version')
      }
      return semver.gt(manifest.version, currentVersion)
        ? {
            version: manifest.version,
            downloadUrl: manifest.downloadUrl,
            releaseNotesUrl: manifest.releaseNotesUrl,
            highlights: manifest.highlights
          }
        : null
    } finally {
      if (inFlightManifest === manifestPromise) inFlightManifest = null
    }
  }

  return {
    async checkManually() {
      try {
        const release = await loadRelease()
        return release
          ? { status: 'available', release }
          : { status: 'up-to-date' }
      } catch {
        return { status: 'error' }
      }
    },
    async checkAutomatically() {
      try {
        const release = await loadRelease()
        if (!release) return null
        const { skippedVersion } = await preferences.read()
        return skippedVersion === release.version ? null : release
      } catch {
        return null
      }
    },
    skip(version) {
      return semver.valid(version)
        ? preferences.skip(version)
        : Promise.reject(new Error('Invalid application update version'))
    }
  }
}

export function normalizeApplicationUpdateManifest(
  value: unknown
): ApplicationUpdateManifest | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Record<string, unknown>
  if (
    candidate.schemaVersion !== 1 ||
    candidate.channel !== 'stable' ||
    typeof candidate.version !== 'string' ||
    !semver.valid(candidate.version)
  ) {
    return null
  }
  const downloadUrl = normalizeUrl(candidate.downloadUrl, ({ origin, pathname }) =>
    origin === 'https://tylina.github.io' && pathname === '/download/'
  )
  // Keep the v1 legacy field valid for already-installed desktop builds. The
  // optional canonical link lets current clients open the source release directly.
  const releaseNotesUrl = normalizeOfficialReleaseNotesUrl(candidate.releaseNotesUrl)
  const canonicalReleaseNotesUrl = candidate.canonicalReleaseNotesUrl
  if (canonicalReleaseNotesUrl !== undefined &&
    canonicalReleaseNotesUrl !== `https://github.com/tylina/tylina/releases/tag/v${candidate.version}`) {
    return null
  }
  const highlights = normalizeManifestHighlights(candidate.highlights)
  return downloadUrl && releaseNotesUrl && highlights
    ? {
        schemaVersion: 1,
        channel: 'stable',
        version: candidate.version,
        downloadUrl,
        releaseNotesUrl: canonicalReleaseNotesUrl ?? releaseNotesUrl,
        highlights
      }
    : null
}

function normalizeManifestHighlights(
  value: unknown
): ApplicationUpdateManifest['highlights'] | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Record<string, unknown>
  const en = normalizeManifestHighlightList(candidate.en)
  const zh = normalizeManifestHighlightList(candidate['zh-CN'])
  return en && zh ? { en, 'zh-CN': zh } : null
}

function normalizeManifestHighlightList(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > 5) return null
  const highlights = value.map((item) =>
    typeof item === 'string' ? item.trim() : ''
  )
  return highlights.every((item) => item.length > 0 && item.length <= 180)
    ? highlights
    : null
}

export async function readApplicationUpdateManifestResponse(
  response: Response
): Promise<unknown> {
  if (!response.ok) throw new Error(`Update manifest HTTP ${response.status}`)
  const declaredLength = Number(response.headers.get('content-length'))
  if (Number.isFinite(declaredLength) && declaredLength > MAX_MANIFEST_BYTES) {
    throw new Error('Application update manifest is too large')
  }
  const text = await response.text()
  if (new TextEncoder().encode(text).byteLength > MAX_MANIFEST_BYTES) {
    throw new Error('Application update manifest is too large')
  }
  return JSON.parse(text) as unknown
}

function normalizeUrl(
  value: unknown,
  accepts: (url: URL) => boolean
): string | null {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    return accepts(url) && url.search === '' && url.hash === '' ? url.href : null
  } catch {
    return null
  }
}
