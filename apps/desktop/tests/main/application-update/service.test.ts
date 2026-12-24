import { describe, expect, test, vi } from 'vitest'

import {
  createApplicationUpdateService,
  normalizeApplicationUpdateManifest,
  readApplicationUpdateManifestResponse
} from '../../../src/main/application-update/service'

const manifest = {
  schemaVersion: 1 as const,
  channel: 'stable' as const,
  version: '0.3.0',
  downloadUrl: 'https://tylina.github.io/download/',
  releaseNotesUrl:
    'https://github.com/tylina/tylina-issues/releases/tag/v0.3.0',
  highlights: {
    en: ['Faster document editing.'],
    'zh-CN': ['更快的文档编辑。']
  }
}

describe('application update service', () => {
  test('returns a validated newer release and deduplicates concurrent checks', async () => {
    let resolveManifest: (value: unknown) => void = () => undefined
    const loadManifest = vi.fn(() => new Promise<unknown>((resolve) => {
      resolveManifest = resolve
    }))
    const preferences = {
      read: vi.fn(async () => ({ skippedVersion: null })),
      skip: vi.fn(async () => undefined)
    }
    const service = createApplicationUpdateService({
      currentVersion: '0.2.0',
      preferences,
      loadManifest
    })

    const manual = service.checkManually()
    const automatic = service.checkAutomatically()
    resolveManifest(manifest)

    await expect(manual).resolves.toEqual({
      status: 'available',
      release: {
        version: manifest.version,
        downloadUrl: manifest.downloadUrl,
        releaseNotesUrl: manifest.releaseNotesUrl,
        highlights: manifest.highlights
      }
    })
    await expect(automatic).resolves.toMatchObject({ version: '0.3.0' })
    expect(loadManifest).toHaveBeenCalledOnce()
  })

  test('prefers the canonical notes while the v1 compatibility link stays valid', async () => {
    const canonicalReleaseNotesUrl = 'https://github.com/tylina/tylina/releases/tag/v0.3.0'
    const service = createApplicationUpdateService({
      currentVersion: '0.2.0',
      preferences: { read: async () => ({ skippedVersion: null }), skip: async () => undefined },
      loadManifest: async () => ({ ...manifest, canonicalReleaseNotesUrl })
    })
    await expect(service.checkManually()).resolves.toMatchObject({
      status: 'available', release: { releaseNotesUrl: canonicalReleaseNotesUrl, downloadUrl: manifest.downloadUrl }
    })
    await expect(service.checkAutomatically()).resolves.toMatchObject({ releaseNotesUrl: canonicalReleaseNotesUrl })
    expect(normalizeApplicationUpdateManifest({ ...manifest, releaseNotesUrl: canonicalReleaseNotesUrl }))
      .toEqual({ ...manifest, releaseNotesUrl: canonicalReleaseNotesUrl })
    for (const url of [
      'https://github.com/tylina/tylina/releases/tag/v0.2.0',
      'https://example.com/tylina/tylina/releases/tag/v0.3.0',
      `${canonicalReleaseNotesUrl}?unexpected=1`, null
    ]) {
      expect(normalizeApplicationUpdateManifest({ ...manifest, canonicalReleaseNotesUrl: url })).toBeNull()
    }
    expect(normalizeApplicationUpdateManifest({
      ...manifest, releaseNotesUrl: 'https://example.com/old', canonicalReleaseNotesUrl
    })).toBeNull()
  })

  test('keeps background failures silent and respects only the skipped version', async () => {
    const preferences = {
      read: vi.fn(async () => ({ skippedVersion: '0.3.0' })),
      skip: vi.fn(async () => undefined)
    }
    const service = createApplicationUpdateService({
      currentVersion: '0.2.0',
      preferences,
      loadManifest: async () => manifest
    })

    await expect(service.checkAutomatically()).resolves.toBeNull()
    preferences.read.mockResolvedValueOnce({ skippedVersion: '0.2.5' })
    await expect(service.checkAutomatically()).resolves.toMatchObject({
      version: '0.3.0'
    })

    const broken = createApplicationUpdateService({
      currentVersion: '0.2.0',
      preferences,
      loadManifest: async () => {
        throw new Error('offline')
      }
    })
    await expect(broken.checkAutomatically()).resolves.toBeNull()
    await expect(broken.checkManually()).resolves.toEqual({ status: 'error' })
  })

  test('reports current or older versions as up to date and validates skip input', async () => {
    const preferences = {
      read: vi.fn(async () => ({ skippedVersion: null })),
      skip: vi.fn(async () => undefined)
    }
    const service = createApplicationUpdateService({
      currentVersion: '0.3.0',
      preferences,
      loadManifest: async () => manifest
    })

    await expect(service.checkManually()).resolves.toEqual({
      status: 'up-to-date'
    })
    await expect(service.skip('not-a-version')).rejects.toThrow('Invalid')
    await service.skip('0.3.0')
    expect(preferences.skip).toHaveBeenCalledWith('0.3.0')
  })

  test('rejects malformed or oversized website manifests', async () => {
    expect(normalizeApplicationUpdateManifest(manifest)).toEqual(manifest)
    expect(normalizeApplicationUpdateManifest({
      ...manifest,
      channel: 'nightly'
    })).toBeNull()
    expect(normalizeApplicationUpdateManifest({
      ...manifest,
      releaseNotesUrl: 'https://example.com/release'
    })).toBeNull()

    const oversized = new Response('x'.repeat(33 * 1024), {
      status: 200
    })
    await expect(readApplicationUpdateManifestResponse(oversized))
      .rejects.toThrow('too large')
    await expect(readApplicationUpdateManifestResponse(new Response('{}', {
      status: 503
    }))).rejects.toThrow('HTTP 503')
  })
})
