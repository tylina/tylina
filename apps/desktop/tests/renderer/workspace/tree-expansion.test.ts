import { describe, expect, test } from 'vitest'

import {
  createActiveWorkspaceFileExpansionKey,
  createWorkspaceTreeActiveRepresentativePath,
  revealActiveWorkspaceFileAncestors
} from '../../../src/renderer/src/workspace/tree-expansion'
import type {
  WorkspaceSidebarTreeItem,
  WorkspaceSidebarWorkspace
} from '../../../src/renderer/src/workspace/ui-model'

describe('workspace tree expansion', () => {
  test('reveals the active source file ancestors before the main file ancestors', () => {
    const workspace = createWorkspace([
      folder('chapters'),
      file('chapters/main.typ', { isMain: true }),
      folder('templates'),
      folder('templates/sections'),
      file('templates/sections/example.typ', { isActive: true })
    ])
    const manuallyExpanded = new Set(['/workspace/assets'])

    expect([...revealActiveWorkspaceFileAncestors(manuallyExpanded, [workspace])]).toEqual([
      '/workspace/assets',
      '/workspace/templates',
      '/workspace/templates/sections'
    ])
  })

  test('reveals main file ancestors when no source file is active', () => {
    const workspace = createWorkspace([
      folder('chapters'),
      folder('chapters/methods'),
      file('chapters/methods/main.typ', { isMain: true })
    ])

    expect([...revealActiveWorkspaceFileAncestors(new Set(), [workspace])]).toEqual([
      '/workspace/chapters',
      '/workspace/chapters/methods'
    ])
  })

  test('keeps the expansion set stable until the active file or its tree ancestry changes', () => {
    const workspace = createWorkspace([file('chapters/main.typ', { isMain: true })])
    const beforeTreeLoad = createActiveWorkspaceFileExpansionKey([workspace])

    workspace.treeItems = [folder('chapters'), file('chapters/main.typ', { isMain: true })]
    const afterTreeLoad = createActiveWorkspaceFileExpansionKey([workspace])
    const expanded = new Set(['/workspace/chapters'])

    expect(afterTreeLoad).not.toBe(beforeTreeLoad)
    expect(revealActiveWorkspaceFileAncestors(expanded, [workspace])).toBe(expanded)
  })

  test('represents a hidden active file with its nearest visible ancestor folder', () => {
    const activeFilePath = '/workspace/chapters/methods/overview.typ'
    const workspace = createWorkspace([
      folder('chapters'),
      folder('chapters/methods'),
      file('chapters/methods/overview.typ', { isActive: true })
    ])

    expect(
      createWorkspaceTreeActiveRepresentativePath(
        workspace,
        new Set([
          '/workspace/chapters',
          '/workspace/chapters/methods',
          '/workspace/chapters/methods/overview.typ'
        ])
      )
    ).toBe(activeFilePath)
    expect(
      createWorkspaceTreeActiveRepresentativePath(
        workspace,
        new Set(['/workspace/chapters', '/workspace/chapters/methods'])
      )
    ).toBe('/workspace/chapters/methods')
    expect(
      createWorkspaceTreeActiveRepresentativePath(
        workspace,
        new Set(['/workspace/chapters'])
      )
    ).toBe('/workspace/chapters')
  })
})

function createWorkspace(treeItems: WorkspaceSidebarTreeItem[]): WorkspaceSidebarWorkspace {
  const mainFilePath = treeItems.find(
    (item) => item.kind === 'file' && item.isMain
  )?.path

  return {
    id: '/workspace',
    kind: 'project',
    label: 'workspace',
    rootPath: '/workspace',
    isActive: true,
    isVirtual: false,
    hasUnsavedChanges: false,
    sourceFileCount: treeItems.filter((item) => item.kind === 'file').length,
    resourceCount: 0,
    entryCount: treeItems.length,
    mainFilePath: mainFilePath ?? null,
    files: [],
    treeItems,
    resources: []
  }
}

function folder(relativePath: string): WorkspaceSidebarTreeItem {
  return {
    kind: 'folder',
    path: `/workspace/${relativePath}`,
    name: relativePath.split('/').at(-1) ?? relativePath,
    relativePath,
    depth: relativePath.split('/').length - 1,
    isExpanded: true
  }
}

function file(
  relativePath: string,
  state: { isMain?: boolean; isActive?: boolean } = {}
): WorkspaceSidebarTreeItem {
  return {
    kind: 'file',
    path: `/workspace/${relativePath}`,
    name: relativePath.split('/').at(-1) ?? relativePath,
    relativePath,
    depth: relativePath.split('/').length - 1,
    isMain: state.isMain ?? false,
    isActive: state.isActive ?? false,
    canOpenAsSource: true,
    canOpenAsMain: true,
    fileKind: 'typst'
  }
}
