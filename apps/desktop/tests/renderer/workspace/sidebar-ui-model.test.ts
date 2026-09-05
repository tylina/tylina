import { describe, expect, test } from 'vitest'

import { createVisibleWorkspaceTreeItems } from '../../../../../packages/editor/src/workspace/sidebar-ui-model'
import type { WorkspaceSidebarTreeItem } from '../../../../../packages/editor/src/workspace/ui-model'

describe('workspace sidebar visibility model', () => {
  test('uses current file contents without rebuilding the structural tree', () => {
    const treeItems: WorkspaceSidebarTreeItem[] = [
      {
        kind: 'folder',
        path: '/project/chapters',
        name: 'chapters',
        relativePath: 'chapters',
        depth: 0,
        isExpanded: true
      },
      {
        kind: 'file',
        path: '/project/chapters/intro.typ',
        name: 'intro.typ',
        relativePath: 'chapters/intro.typ',
        depth: 1,
        isMain: false,
        isActive: true,
        canOpenAsSource: true,
        canOpenAsMain: true,
        fileKind: 'typst',
        searchContent: 'stale contents'
      }
    ]

    const visibleItems = createVisibleWorkspaceTreeItems({
      treeItems,
      expandedFolderPaths: new Set(),
      fileNameSearchQuery: '',
      fileContentSearchQuery: 'current contents',
      workspaceRootPath: '/project',
      resolveFileSearchContent: () => 'current contents'
    })

    expect(visibleItems.map((item) => item.path)).toEqual([
      '/project/chapters',
      '/project/chapters/intro.typ'
    ])
  })
})
