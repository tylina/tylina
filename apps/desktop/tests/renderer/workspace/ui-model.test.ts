import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '@tylina/document-intelligence'

import { createWorkspaceSidebarModel, setWorkspaceMainFile } from '../../../src/renderer/src/workspace/ui-model'

describe('workspace UI model', () => {
  test('creates a Typora-like workspace list model for untitled and project workspaces', () => {
    const untitled = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '= Untitled\n',
        '/untitled/notes.typ': '= Notes\n'
      },
      resources: {
        '/untitled/asset.svg': {
          path: '/untitled/asset.svg',
          kind: 'image',
          contentsBase64: 'PHN2ZyAvPg=='
        }
      }
    })
    const project = createWorkspaceState({
      rootPath: '/Users/orangex4/workspace/paper',
      mainFilePath: '/Users/orangex4/workspace/paper/main.typ',
      files: {
        '/Users/orangex4/workspace/paper/main.typ': '= Paper\n',
        '/Users/orangex4/workspace/paper/chapters/intro.typ': '= Intro\n'
      },
      resources: {
        '/Users/orangex4/workspace/paper/images/cover.svg': {
          path: '/Users/orangex4/workspace/paper/images/cover.svg',
          kind: 'image',
          contentsBase64: 'PHN2ZyAvPg=='
        }
      }
    })

    expect(
      createWorkspaceSidebarModel({
        workspaces: [untitled, project],
        activeWorkspaceRootPath: project.rootPath,
        activeFilePath: '/Users/orangex4/workspace/paper/chapters/intro.typ',
        isCollapsed: false
      })
    ).toEqual({
      isCollapsed: false,
      recentEntries: [
        {
          id: 'untitled:/untitled:/untitled/main.typ',
          kind: 'untitled',
          label: 'Untitled',
          title: 'Untitled',
          pathSummary: '/untitled',
          contentSummary: 'Untitled',
          rootPath: '/untitled',
          mainFilePath: '/untitled/main.typ',
          subtitle: '2 typ / 1 resource',
          isActive: false,
          updatedAt: 0
        },
        {
          id: 'workspace:/Users/orangex4/workspace/paper',
          kind: 'workspace',
          label: 'paper',
          title: 'paper',
          pathSummary: '/Users/orangex4/workspace/paper',
          contentSummary: null,
          rootPath: '/Users/orangex4/workspace/paper',
          mainFilePath: '/Users/orangex4/workspace/paper/main.typ',
          subtitle: '2 typ / 1 resource',
          isActive: true,
          updatedAt: 0
        }
      ],
      workspaces: [
        {
          id: '/untitled',
          kind: 'untitled',
          label: 'Untitled',
          rootPath: '/untitled',
          isActive: false,
          isVirtual: true,
          hasUnsavedChanges: true,
          sourceFileCount: 2,
          resourceCount: 1,
          mainFilePath: '/untitled/main.typ',
          files: [
            {
              path: '/untitled/main.typ',
              name: 'main.typ',
              relativePath: 'main.typ',
              depth: 0,
              isMain: true,
              isActive: true,
              canOpenAsMain: true
            },
            {
              path: '/untitled/notes.typ',
              name: 'notes.typ',
              relativePath: 'notes.typ',
              depth: 0,
              isMain: false,
              isActive: false,
              canOpenAsMain: true
            }
          ],
          resources: [
            {
              path: '/untitled/asset.svg',
              name: 'asset.svg',
              relativePath: 'asset.svg',
              kind: 'image'
            }
          ],
          treeItems: [
            {
              kind: 'file',
              path: '/untitled/main.typ',
              name: 'main.typ',
              relativePath: 'main.typ',
              depth: 0,
              isMain: true,
              isActive: true,
              canOpenAsMain: true
            },
            {
              kind: 'file',
              path: '/untitled/notes.typ',
              name: 'notes.typ',
              relativePath: 'notes.typ',
              depth: 0,
              isMain: false,
              isActive: false,
              canOpenAsMain: true
            }
          ]
        },
        {
          id: '/Users/orangex4/workspace/paper',
          kind: 'project',
          label: 'paper',
          rootPath: '/Users/orangex4/workspace/paper',
          isActive: true,
          isVirtual: false,
          hasUnsavedChanges: false,
          sourceFileCount: 2,
          resourceCount: 1,
          mainFilePath: '/Users/orangex4/workspace/paper/main.typ',
          files: [
            {
              path: '/Users/orangex4/workspace/paper/chapters/intro.typ',
              name: 'intro.typ',
              relativePath: 'chapters/intro.typ',
              depth: 1,
              isMain: false,
              isActive: true,
              canOpenAsMain: true
            },
            {
              path: '/Users/orangex4/workspace/paper/main.typ',
              name: 'main.typ',
              relativePath: 'main.typ',
              depth: 0,
              isMain: true,
              isActive: false,
              canOpenAsMain: true
            }
          ],
          resources: [
            {
              path: '/Users/orangex4/workspace/paper/images/cover.svg',
              name: 'cover.svg',
              relativePath: 'images/cover.svg',
              kind: 'image'
            }
          ],
          treeItems: [
            {
              kind: 'folder',
              path: '/Users/orangex4/workspace/paper/chapters',
              name: 'chapters',
              relativePath: 'chapters',
              depth: 0,
              isExpanded: true
            },
            {
              kind: 'file',
              path: '/Users/orangex4/workspace/paper/chapters/intro.typ',
              name: 'intro.typ',
              relativePath: 'chapters/intro.typ',
              depth: 1,
              isMain: false,
              isActive: true,
              canOpenAsMain: true
            },
            {
              kind: 'file',
              path: '/Users/orangex4/workspace/paper/main.typ',
              name: 'main.typ',
              relativePath: 'main.typ',
              depth: 0,
              isMain: true,
              isActive: false,
              canOpenAsMain: true
            }
          ]
        }
      ]
    })
  })

  test('prefers persisted recent entries as the first workspace sidebar layer', () => {
    const workspace = createWorkspaceState({
      rootPath: '/Users/orangex4/workspace/paper',
      mainFilePath: '/Users/orangex4/workspace/paper/main.typ',
      files: {
        '/Users/orangex4/workspace/paper/main.typ': '= Paper\n',
        '/Users/orangex4/Desktop/scratch.typ': '= Scratch file\n正文\n',
        '/untitled/main.typ': '= Untitled draft title\n'
      }
    })

    const model = createWorkspaceSidebarModel({
      workspaces: [workspace],
      activeWorkspaceRootPath: workspace.rootPath,
      recentEntries: [
        {
          kind: 'file',
          rootPath: '/Users/orangex4/Desktop/scratch.typ',
          mainFilePath: '/Users/orangex4/Desktop/scratch.typ',
          label: 'scratch.typ',
          updatedAt: 20
        },
        {
          kind: 'workspace',
          rootPath: workspace.rootPath,
          mainFilePath: workspace.mainFilePath,
          label: 'paper',
          updatedAt: 30
        },
        {
          kind: 'untitled',
          rootPath: '/untitled',
          mainFilePath: '/untitled/main.typ',
          label: 'Untitled',
          updatedAt: 10
        }
      ]
    })

    expect(model.recentEntries).toEqual([
      {
        id: 'workspace:/Users/orangex4/workspace/paper',
        kind: 'workspace',
        label: 'paper',
        title: 'paper',
        pathSummary: '/Users/orangex4/workspace/paper',
        contentSummary: null,
        rootPath: '/Users/orangex4/workspace/paper',
        mainFilePath: '/Users/orangex4/workspace/paper/main.typ',
        subtitle: 'main.typ',
        isActive: true,
        updatedAt: 30
      },
      {
        id: 'file:/Users/orangex4/Desktop/scratch.typ:/Users/orangex4/Desktop/scratch.typ',
        kind: 'file',
        label: 'scratch.typ',
        title: 'scratch.typ',
        pathSummary: '/Users/orangex4/Desktop/scratch.typ',
        contentSummary: 'Scratch file',
        rootPath: '/Users/orangex4/Desktop/scratch.typ',
        mainFilePath: '/Users/orangex4/Desktop/scratch.typ',
        subtitle: 'scratch.typ',
        isActive: false,
        updatedAt: 20
      },
      {
        id: 'untitled:/untitled:/untitled/main.typ',
        kind: 'untitled',
        label: 'Untitled',
        title: 'Untitled',
        pathSummary: '/untitled',
        contentSummary: 'Untitled draft title',
        rootPath: '/untitled',
        mainFilePath: '/untitled/main.typ',
        subtitle: 'main.typ',
        isActive: false,
        updatedAt: 10
      }
    ])
  })

  test('treats an empty persisted recent list as intentionally empty', () => {
    const workspace = createWorkspaceState({
      rootPath: '/Users/orangex4/workspace/paper',
      mainFilePath: '/Users/orangex4/workspace/paper/main.typ',
      files: {
        '/Users/orangex4/workspace/paper/main.typ': '= Paper\n'
      }
    })

    const model = createWorkspaceSidebarModel({
      workspaces: [workspace],
      activeWorkspaceRootPath: workspace.rootPath,
      recentEntries: []
    })

    expect(model.recentEntries).toEqual([])
  })

  test('shows a no-main workspace recent entry without inventing a main file', () => {
    const model = createWorkspaceSidebarModel({
      workspaces: [],
      recentEntries: [
        {
          kind: 'workspace',
          rootPath: '/Users/orangex4/workspace/book',
          mainFilePath: null,
          label: 'book',
          updatedAt: 40
        }
      ]
    })

    expect(model.recentEntries).toEqual([
      {
        id: 'workspace:/Users/orangex4/workspace/book',
        kind: 'workspace',
        label: 'book',
        title: 'book',
        pathSummary: '/Users/orangex4/workspace/book',
        contentSummary: null,
        rootPath: '/Users/orangex4/workspace/book',
        mainFilePath: null,
        subtitle: 'No main file',
        isActive: false,
        updatedAt: 40
      }
    ])
  })

  test('shows a browsing workspace file tree before a main file is selected', () => {
    const model = createWorkspaceSidebarModel({
      workspaces: [],
      browsingWorkspace: {
        rootPath: '/Users/orangex4/workspace/book',
        mainFilePath: null,
        activeSourceFilePath: null,
        files: {
          '/Users/orangex4/workspace/book/main.typ': {
            path: '/Users/orangex4/workspace/book/main.typ',
            contents: '= Main\n'
          },
          '/Users/orangex4/workspace/book/chapters/one.typ': {
            path: '/Users/orangex4/workspace/book/chapters/one.typ',
            contents: '= One\n'
          }
        },
        resources: {}
      },
      activeWorkspaceRootPath: '/Users/orangex4/workspace/book',
      recentEntries: [
        {
          kind: 'workspace',
          rootPath: '/Users/orangex4/workspace/book',
          mainFilePath: null,
          label: 'book',
          updatedAt: 40
        }
      ]
    })

    expect(model.recentEntries[0]?.isActive).toBe(true)
    expect(model.workspaces[0]).toEqual(
      expect.objectContaining({
        rootPath: '/Users/orangex4/workspace/book',
        mainFilePath: null,
        isActive: true,
        sourceFileCount: 2
      })
    )
    expect(model.workspaces[0]?.treeItems).toEqual([
      {
        kind: 'folder',
        path: '/Users/orangex4/workspace/book/chapters',
        name: 'chapters',
        relativePath: 'chapters',
        depth: 0,
        isExpanded: true
      },
      {
        kind: 'file',
        path: '/Users/orangex4/workspace/book/chapters/one.typ',
        name: 'one.typ',
        relativePath: 'chapters/one.typ',
        depth: 1,
        isMain: false,
        isActive: false,
        canOpenAsMain: true
      },
      {
        kind: 'file',
        path: '/Users/orangex4/workspace/book/main.typ',
        name: 'main.typ',
        relativePath: 'main.typ',
        depth: 0,
        isMain: false,
        isActive: false,
        canOpenAsMain: true
      }
    ])
  })

  test('localizes the default Draft title without using the stable storage id as UI text', () => {
    const workspace = createWorkspaceState({
      rootPath: '/drafts/20260706-154530',
      mainFilePath: '/drafts/20260706-154530/main.typ',
      files: {
        '/drafts/20260706-154530/main.typ': '= 草稿\n'
      }
    })

    const model = createWorkspaceSidebarModel({
      workspaces: [workspace],
      activeWorkspaceRootPath: workspace.rootPath,
      recentEntries: [
        {
          kind: 'untitled',
          rootPath: workspace.rootPath,
          mainFilePath: workspace.mainFilePath,
          label: 'Untitled',
          updatedAt: 20
        }
      ],
      locale: 'zh-CN'
    })

    expect(model.recentEntries[0]).toEqual(
      expect.objectContaining({
        label: 'Untitled',
        title: '未命名',
        pathSummary: '/drafts/20260706-154530'
      })
    )
    expect(model.workspaces[0]).toEqual(
      expect.objectContaining({
        label: '未命名',
        rootPath: '/drafts/20260706-154530'
      })
    )
  })

  test('switches a workspace main file without inventing a source revision', () => {
    const workspace = createWorkspaceState({
      rootPath: '/Users/orangex4/workspace/book',
      mainFilePath: '/Users/orangex4/workspace/book/main.typ',
      files: {
        '/Users/orangex4/workspace/book/main.typ': '= Main\n',
        '/Users/orangex4/workspace/book/chapter.typ': '= Chapter\n'
      }
    })

    const switched = setWorkspaceMainFile(
      workspace,
      '/Users/orangex4/workspace/book/chapter.typ'
    )

    expect(switched).toEqual({
      ...workspace,
      mainFilePath: '/Users/orangex4/workspace/book/chapter.typ'
    })
    expect(switched.sourceRevision).toBe(workspace.sourceRevision)
    expect(switched.renderGeneration).toBe(workspace.renderGeneration)
  })

  test('builds folder-aware file tree entries for Monaco-ready workspace navigation', () => {
    const workspace = createWorkspaceState({
      rootPath: '/Users/orangex4/workspace/paper',
      mainFilePath: '/Users/orangex4/workspace/paper/main.typ',
      files: {
        '/Users/orangex4/workspace/paper/main.typ': '= Paper\n',
        '/Users/orangex4/workspace/paper/chapters/intro.typ': '= Intro\n',
        '/Users/orangex4/workspace/paper/chapters/methods/overview.typ': '= Methods\n',
        '/Users/orangex4/workspace/paper/notes.md': '# Notes\n'
      }
    })

    const model = createWorkspaceSidebarModel({
      workspaces: [workspace],
      activeFilePath: '/Users/orangex4/workspace/paper/chapters/intro.typ'
    })

    expect(model.workspaces[0]?.treeItems).toEqual([
      {
        kind: 'folder',
        path: '/Users/orangex4/workspace/paper/chapters',
        name: 'chapters',
        relativePath: 'chapters',
        depth: 0,
        isExpanded: true
      },
      {
        kind: 'file',
        path: '/Users/orangex4/workspace/paper/chapters/intro.typ',
        name: 'intro.typ',
        relativePath: 'chapters/intro.typ',
        depth: 1,
        isMain: false,
        isActive: true,
        canOpenAsMain: true
      },
      {
        kind: 'folder',
        path: '/Users/orangex4/workspace/paper/chapters/methods',
        name: 'methods',
        relativePath: 'chapters/methods',
        depth: 1,
        isExpanded: true
      },
      {
        kind: 'file',
        path: '/Users/orangex4/workspace/paper/chapters/methods/overview.typ',
        name: 'overview.typ',
        relativePath: 'chapters/methods/overview.typ',
        depth: 2,
        isMain: false,
        isActive: false,
        canOpenAsMain: true
      },
      {
        kind: 'file',
        path: '/Users/orangex4/workspace/paper/main.typ',
        name: 'main.typ',
        relativePath: 'main.typ',
        depth: 0,
        isMain: true,
        isActive: false,
        canOpenAsMain: true
      },
      {
        kind: 'file',
        path: '/Users/orangex4/workspace/paper/notes.md',
        name: 'notes.md',
        relativePath: 'notes.md',
        depth: 0,
        isMain: false,
        isActive: false,
        canOpenAsMain: false
      }
    ])
  })

  test('marks collapsed state and non-Typst files so the UI does not guess main-file actions', () => {
    const workspace = createWorkspaceState({
      rootPath: '/untitled',
      mainFilePath: '/untitled/main.typ',
      files: {
        '/untitled/main.typ': '= Main\n',
        '/untitled/notes.typ': '= Notes\n',
        '/untitled/readme.md': '# Notes\n'
      }
    })

    const model = createWorkspaceSidebarModel({
      workspaces: [workspace],
      isCollapsed: true
    })

    expect(model.isCollapsed).toBe(true)
    expect(model.workspaces[0]?.files).toEqual([
      expect.objectContaining({
        path: '/untitled/main.typ',
        canOpenAsMain: true,
        isMain: true
      }),
      expect.objectContaining({
        path: '/untitled/notes.typ',
        canOpenAsMain: true,
        isMain: false
      }),
      expect.objectContaining({
        path: '/untitled/readme.md',
        canOpenAsMain: false,
        isMain: false
      })
    ])
  })

  test('marks changed project workspaces as unsaved without treating them as virtual', () => {
    const workspace = {
      ...createWorkspaceState({
        rootPath: '/Users/orangex4/workspace/paper',
        mainFilePath: '/Users/orangex4/workspace/paper/main.typ',
        files: {
          '/Users/orangex4/workspace/paper/main.typ': '= Main\n',
          '/Users/orangex4/workspace/paper/notes.typ': '= Notes\n',
          '/Users/orangex4/workspace/paper/readme.md': '# Notes\n'
        },
        resources: {
          '/Users/orangex4/workspace/paper/data.csv': {
            path: '/Users/orangex4/workspace/paper/data.csv',
            kind: 'data',
            contentsBase64: 'YSxiCg=='
          }
        }
      }),
      sourceRevision: 4
    }

    const model = createWorkspaceSidebarModel({
      workspaces: [workspace]
    })

    expect(model.workspaces[0]).toEqual(
      expect.objectContaining({
        kind: 'project',
        isVirtual: false,
        hasUnsavedChanges: true,
        sourceFileCount: 2,
        resourceCount: 1
      })
    )
  })
})
