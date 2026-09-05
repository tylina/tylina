import { describe, expect, test } from 'vitest'

import {
  createActiveWorkspaceTitle,
  isPersistedRecentEntryActive,
  resolveActiveRecentEntryKind
} from '../../../../../packages/editor/src/workspace/current-entry'

describe('current workspace entry', () => {
  test('distinguishes a standalone file from a folder workspace at the same root', () => {
    const rootPath = '/Users/example/paper'
    const mainFilePath = `${rootPath}/main.typ`
    const fileEntry = {
      kind: 'file' as const,
      rootPath: mainFilePath,
      mainFilePath,
      label: 'main.typ',
      updatedAt: 20
    }
    const workspaceEntry = {
      kind: 'workspace' as const,
      rootPath,
      mainFilePath,
      label: 'paper',
      updatedAt: 10
    }

    expect(
      isPersistedRecentEntryActive(fileEntry, {
        kind: 'file',
        rootPath,
        mainFilePath
      })
    ).toBe(true)
    expect(
      isPersistedRecentEntryActive(workspaceEntry, {
        kind: 'file',
        rootPath,
        mainFilePath
      })
    ).toBe(false)
    expect(
      isPersistedRecentEntryActive(workspaceEntry, {
        kind: 'workspace',
        rootPath,
        mainFilePath
      })
    ).toBe(true)
    expect(
      isPersistedRecentEntryActive(fileEntry, {
        kind: 'workspace',
        rootPath,
        mainFilePath
      })
    ).toBe(false)
  })

  test('derives the recent-entry kind from the document session identity', () => {
    expect(
      resolveActiveRecentEntryKind({
        rootPath: '/Users/example/paper',
        documentInteractionScope: 'entry',
        isBrowsingWorkspace: false
      })
    ).toBe('file')
    expect(
      resolveActiveRecentEntryKind({
        rootPath: '/drafts/20260710-102020',
        documentInteractionScope: 'workspace',
        isBrowsingWorkspace: false
      })
    ).toBe('untitled')
    expect(
      resolveActiveRecentEntryKind({
        rootPath: '/Users/example/paper',
        documentInteractionScope: 'workspace',
        isBrowsingWorkspace: false
      })
    ).toBe('workspace')
    expect(
      resolveActiveRecentEntryKind({
        rootPath: '/Users/example/paper',
        documentInteractionScope: 'entry',
        isBrowsingWorkspace: true
      })
    ).toBe('workspace')
  })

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
        kind: 'untitled',
        rootPath: currentRootPath,
        mainFilePath: currentMainFilePath
      })
    ).toBe(true)
    expect(
      createActiveWorkspaceTitle({
        recentEntries: [activeDraft],
        identity: {
          kind: 'untitled',
          rootPath: currentRootPath,
          mainFilePath: currentMainFilePath
        },
        locale: 'en-US'
      })
    ).toBe('Lecture draft')
  })
})
