import { describe, expect, test } from 'vitest'

import {
  normalizeApplicationUpdateCheckResult,
  normalizeApplicationUpdateRelease
} from '@tylina/editor-host/application-update'

const release = {
  version: '0.3.0',
  downloadUrl: 'https://tylina.github.io/download/',
  releaseNotesUrl:
    'https://github.com/tylina/tylina-issues/releases/tag/v0.3.0',
  highlights: {
    en: ['Faster document editing.'],
    'zh-CN': ['更快的文档编辑。']
  }
}

describe('application update IPC values', () => {
  test('accepts only bounded releases hosted by official Tylina surfaces', () => {
    expect(normalizeApplicationUpdateRelease(release)).toEqual(release)
    expect(normalizeApplicationUpdateCheckResult({
      status: 'available',
      release
    })).toEqual({ status: 'available', release })

    expect(normalizeApplicationUpdateRelease({
      ...release,
      downloadUrl: 'https://example.com/Tylina.dmg'
    })).toBeNull()
    expect(normalizeApplicationUpdateRelease({
      ...release,
      releaseNotesUrl: 'https://example.com/release-notes'
    })).toBeNull()
    expect(normalizeApplicationUpdateRelease({
      ...release,
      highlights: { en: [], 'zh-CN': ['更新。'] }
    })).toBeNull()
    expect(normalizeApplicationUpdateRelease({
      ...release,
      highlights: {
        en: ['x'.repeat(181)],
        'zh-CN': ['更新。']
      }
    })).toBeNull()
  })

  test('accepts canonical release notes without widening the GitHub allowlist', () => {
    const releaseNotesUrl = 'https://github.com/tylina/tylina/releases/tag/v0.3.0'
    expect(normalizeApplicationUpdateRelease({ ...release, releaseNotesUrl }))
      .toEqual({ ...release, releaseNotesUrl })
    for (const url of [
      'https://github.com/tylina/tylina-unofficial/releases/tag/v0.3.0',
      'https://github.com/tylina/tylina/releases-other/tag/v0.3.0',
      `${releaseNotesUrl}?unexpected=1`,
      `${releaseNotesUrl}#unexpected`
    ]) {
      expect(normalizeApplicationUpdateRelease({ ...release, releaseNotesUrl: url })).toBeNull()
    }
  })

  test('normalizes terminal check states without trusting extra data', () => {
    expect(normalizeApplicationUpdateCheckResult({
      status: 'up-to-date',
      release
    })).toEqual({ status: 'up-to-date' })
    expect(normalizeApplicationUpdateCheckResult({ status: 'error' }))
      .toEqual({ status: 'error' })
    expect(normalizeApplicationUpdateCheckResult({ status: 'checking' }))
      .toBeNull()
  })
})
