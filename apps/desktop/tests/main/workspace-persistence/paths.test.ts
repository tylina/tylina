import { describe, expect, test } from 'vitest'

import {
  createTylinaUserDataDir,
  createWorkspacePersistencePaths
} from '../../../src/main/workspace-persistence/paths'

describe('workspace persistence paths', () => {
  test('keeps Tylina data inside a dedicated app data directory', () => {
    expect(
      createTylinaUserDataDir({
        appDataPath: '/Users/example/Library/Application Support'
      })
    ).toBe('/Users/example/Library/Application Support/Tylina')
  })

  test('allows tests and smoke runs to use an isolated app data directory', () => {
    expect(
      createTylinaUserDataDir({
        appDataPath: '/Users/example/Library/Application Support',
        overridePath: '/tmp/tylina-user-data-smoke'
      })
    ).toBe('/tmp/tylina-user-data-smoke')
  })

  test('names versioned settings, frequent recent state, and drafts explicitly', () => {
    expect(createWorkspacePersistencePaths('/Users/example/Library/Application Support/Tylina'))
      .toEqual({
        appDataDir: '/Users/example/Library/Application Support/Tylina',
        versionDir: '/Users/example/Library/Application Support/Tylina/v1',
        settingsFilePath: '/Users/example/Library/Application Support/Tylina/v1/settings.json',
        recentFilePath: '/Users/example/Library/Application Support/Tylina/v1/recent.json',
        draftsDirPath: '/Users/example/Library/Application Support/Tylina/v1/drafts',
        historyDirPath: '/Users/example/Library/Application Support/Tylina/v1/history',
        templateStateFilePath:
          '/Users/example/Library/Application Support/Tylina/v1/templates.json'
      })
  })
})
