import { describe, expect, test } from 'vitest'

import {
  createActiveWorkspaceTitle,
  isPersistedRecentEntryActive
} from '../../../src/renderer/src/workspace/current-entry'

describe('current workspace entry', () => {
  test('uses a Draft root as its active identity and keeps its custom title', () => {
    const currentRootPath = '/drafts/20260710-102020'
    const currentMainFilePath = `${currentRootPath}/main.typ`
    const activeDraft = {
      kind: 'untitled' as const,
      rootPath: currentRootPath,
      mainFilePath: `${currentRootPath}/previous-main.typ`,
      label: 'Lecture draft',
      updatedAt: 20
    }

    expect(
      isPersistedRecentEntryActive(activeDraft, {
        rootPath: currentRootPath,
        mainFilePath: currentMainFilePath
      })
    ).toBe(true)
    expect(
      createActiveWorkspaceTitle({
        recentEntries: [activeDraft],
        identity: { rootPath: currentRootPath, mainFilePath: currentMainFilePath },
        locale: 'en-US'
      })
    ).toBe('Lecture draft')
  })
})
