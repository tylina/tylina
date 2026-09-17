import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

import {
  createTylinaUserDataDir,
  createWorkspacePersistencePaths
} from '../../../src/main/workspace-persistence/paths'

describe('workspace persistence paths', () => {
  test('keeps Tylina data inside a dedicated app data directory', () => {
    const appDataPath = '/Users/example/Library/Application Support'
    expect(
      createTylinaUserDataDir({
        appDataPath
      })
    ).toBe(join(appDataPath, 'Tylina'))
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
    const appDataDir = '/Users/example/Library/Application Support/Tylina'
    const versionDir = join(appDataDir, 'v1')
    expect(createWorkspacePersistencePaths(appDataDir))
      .toEqual({
        appDataDir,
        versionDir,
        settingsFilePath: join(versionDir, 'settings.json'),
        recentFilePath: join(versionDir, 'recent.json'),
        draftsDirPath: join(versionDir, 'drafts'),
        historyDirPath: join(versionDir, 'history'),
        templateStateFilePath: join(versionDir, 'templates.json'),
        agentConfigFilePath: join(versionDir, 'agents.json'),
        mcpServerConfigFilePath: join(versionDir, 'mcp-servers.json'),
        applicationUpdatePreferencesFilePath: join(versionDir, 'updates.json'),
        coreSkillCollectionsDirPath: join(versionDir, 'core-skills')
      })
  })
})
