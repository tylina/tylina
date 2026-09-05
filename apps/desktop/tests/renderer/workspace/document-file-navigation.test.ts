import { createWorkspaceState } from '@tylina/document-intelligence'
import { describe, expect, test } from 'vitest'

import {
  createInitialEditorStateFromWorkspace,
  toggleDocumentFileFocus
} from '../../../../../packages/editor/src/editor/state'
import {
  createNoMainBrowsingWorkspaceRecord,
  togglePersistedDocumentFileNavigationPolicy,
  updateRecentDocumentFileNavigationPolicy
} from '../../../../../packages/editor/src/workspace/document-file-navigation'

describe('workspace Document file navigation persistence', () => {
  test('turns the current workspace into no-main browsing state without losing its policy', () => {
    const mainFilePath = '/project/main.typ'
    const chapterFilePath = '/project/chapter.typ'
    const state = toggleDocumentFileFocus(
      createInitialEditorStateFromWorkspace(createWorkspaceState({
        rootPath: '/project',
        mainFilePath,
        files: {
          [mainFilePath]: 'Main',
          [chapterFilePath]: 'Chapter'
        }
      })),
      chapterFilePath
    )

    expect(createNoMainBrowsingWorkspaceRecord({ state })).toMatchObject({
      rootPath: '/project',
      mainFilePath: null,
      activeSourceFilePath: null,
      documentFileNavigationPolicy: {
        focusFilePath: chapterFilePath,
        visibilityOverrides: {}
      }
    })
  })

  test('stores and clears policy metadata on the matching workspace recent', () => {
    const entries = [{
      kind: 'workspace' as const,
      rootPath: '/project',
      mainFilePath: '/project/main.typ',
      label: 'project',
      updatedAt: 1
    }]
    const focused = updateRecentDocumentFileNavigationPolicy({
      entries,
      rootPath: '/project',
      policy: { focusFilePath: '/project/chapter.typ', visibilityOverrides: {} },
      updatedAt: 2
    })
    const cleared = updateRecentDocumentFileNavigationPolicy({
      entries: focused,
      rootPath: '/project',
      policy: { focusFilePath: null, visibilityOverrides: {} },
      updatedAt: 3
    })

    expect(focused[0]?.documentFileNavigationPolicy?.focusFilePath).toBe(
      '/project/chapter.typ'
    )
    expect(cleared[0]?.documentFileNavigationPolicy).toBeUndefined()
  })

  test('toggles ignore and focus for an unloaded structural file while browsing', () => {
    const mainFilePath = '/project/main.typ'
    const chapterFilePath = '/project/chapter.typ'
    const workspace = {
      rootPath: '/project',
      mainFilePath: null,
      activeSourceFilePath: null,
      filePaths: [mainFilePath, chapterFilePath],
      files: {},
      resources: {}
    }

    const invisible = togglePersistedDocumentFileNavigationPolicy({
      workspace,
      filePath: chapterFilePath,
      kind: 'invisible'
    })
    const focused = togglePersistedDocumentFileNavigationPolicy({
      workspace: { ...workspace, documentFileNavigationPolicy: invisible! },
      filePath: chapterFilePath,
      kind: 'focus'
    })

    expect(invisible?.visibilityOverrides[chapterFilePath]).toBe('invisible')
    expect(focused?.focusFilePath).toBe(chapterFilePath)
    expect(focused?.visibilityOverrides[chapterFilePath]).toBe('visible')
  })
})
