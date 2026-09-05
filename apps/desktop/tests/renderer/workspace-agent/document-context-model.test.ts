import { describe, expect, test } from 'vitest'

import {
  areWorkspaceAgentDocumentContextsEquivalent,
  createWorkspaceAgentDocumentContext
} from '../../../../../packages/editor/src/workspace-agent/document-context-model'
import type {
  WorkspaceSidebarWorkspace
} from '../../../../../packages/editor/src/workspace/ui-model'

describe('workspace Agent document context', () => {
  test('merges main and active roles for the same canonical workspace file', () => {
    const context = createWorkspaceAgentDocumentContext([
      createWorkspace({
        mainRelativePath: 'main.typ',
        activeRelativePath: 'main.typ',
        contents: {
          'main.typ': '= Notes'
        }
      })
    ])

    expect(context).toMatchObject({
      workspaceRootPath: '/workspace',
      workspaceName: 'workspace',
      documentState: 'content',
      issues: []
    })
    expect(context?.entries).toEqual([{
      attachment: {
        kind: 'workspace-entry',
        path: 'main.typ',
        entryKind: 'file'
      },
      name: 'main.typ',
      roles: ['main', 'active']
    }])
  })

  test('keeps distinct main and active files ordered and marks blank documents', () => {
    const context = createWorkspaceAgentDocumentContext([
      createWorkspace({
        mainRelativePath: 'main.typ',
        activeRelativePath: 'chapters/intro.typ',
        contents: {
          'main.typ': ' \n',
          'chapters/intro.typ': '= Introduction'
        }
      })
    ])

    expect(context?.documentState).toBe('blank')
    expect(context?.entries.map((entry) => ({
      path: entry.attachment.path,
      roles: entry.roles
    }))).toEqual([
      { path: 'main.typ', roles: ['main'] },
      { path: 'chapters/intro.typ', roles: ['active'] }
    ])
  })

  test('exposes missing or unconfigured main files instead of inventing context', () => {
    const unavailable = createWorkspaceAgentDocumentContext([
      createWorkspace({
        mainRelativePath: 'missing.typ',
        activeRelativePath: 'notes.typ',
        contents: {
          'notes.typ': 'Notes'
        },
        includeMain: false
      })
    ])
    const unconfigured = createWorkspaceAgentDocumentContext([
      createWorkspace({
        mainRelativePath: null,
        activeRelativePath: 'notes.typ',
        contents: {
          'notes.typ': 'Notes'
        }
      })
    ])

    expect(unavailable?.issues).toEqual([{
      role: 'main',
      path: 'missing.typ',
      reason: 'unavailable'
    }])
    expect(unconfigured?.issues).toEqual([{
      role: 'main',
      path: null,
      reason: 'not-configured'
    }])
  })

  test('detects session context changes without comparing source contents', () => {
    const first = createWorkspaceAgentDocumentContext([
      createWorkspace({
        mainRelativePath: 'main.typ',
        activeRelativePath: 'main.typ',
        contents: { 'main.typ': '= First' }
      })
    ])
    const edited = createWorkspaceAgentDocumentContext([
      createWorkspace({
        mainRelativePath: 'main.typ',
        activeRelativePath: 'main.typ',
        contents: { 'main.typ': '= Edited' }
      })
    ])
    const switched = createWorkspaceAgentDocumentContext([
      createWorkspace({
        mainRelativePath: 'main.typ',
        activeRelativePath: 'chapter.typ',
        contents: {
          'main.typ': '= Edited',
          'chapter.typ': '= Chapter'
        }
      })
    ])

    expect(areWorkspaceAgentDocumentContextsEquivalent(first, edited)).toBe(true)
    expect(areWorkspaceAgentDocumentContextsEquivalent(first, switched)).toBe(false)
  })
})

function createWorkspace({
  mainRelativePath,
  activeRelativePath,
  contents,
  includeMain = true
}: {
  mainRelativePath: string | null
  activeRelativePath: string
  contents: Record<string, string>
  includeMain?: boolean
}): WorkspaceSidebarWorkspace {
  const filePaths = Object.keys(contents).filter(
    (path) => includeMain || path !== mainRelativePath
  )
  return {
    id: '/workspace',
    kind: 'project',
    label: 'workspace',
    rootPath: '/workspace',
    isActive: true,
    isVirtual: false,
    hasUnsavedChanges: false,
    sourceFileCount: filePaths.length,
    resourceCount: 0,
    entryCount: filePaths.length,
    mainFilePath: mainRelativePath
      ? `/workspace/${mainRelativePath}`
      : null,
    files: filePaths.map((relativePath) => ({
      path: `/workspace/${relativePath}`,
      name: relativePath.split('/').at(-1) ?? relativePath,
      relativePath,
      depth: relativePath.split('/').length - 1,
      isMain: relativePath === mainRelativePath,
      isActive: relativePath === activeRelativePath,
      canOpenAsSource: true,
      canOpenAsMain: true,
      fileKind: 'typst',
      searchContent: contents[relativePath]
    })),
    treeItems: []
  }
}
