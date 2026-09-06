import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '@tylina/document-intelligence'

import { createWorkspaceSidebarModel, setWorkspaceMainFile } from '../../../../../packages/editor/src/workspace/ui-model'

describe('workspace UI model', () => {
  test('keeps unloaded external text files visible and openable in the file tree', () => {
    const mainFilePath = '/project/main.typ'
    const notesPath = '/project/notes.md'
    const workspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath,
      rootAccess: 'filesystem',
      filePaths: [mainFilePath, notesPath],
      files: { [mainFilePath]: '= Main\n' }
    })

    const model = createWorkspaceSidebarModel({ workspaces: [workspace] })

    expect(model.workspaces[0]?.treeItems).toEqual([
      expect.objectContaining({ path: mainFilePath, canOpenAsSource: true, canOpenAsMain: true }),
      expect.objectContaining({ path: notesPath, canOpenAsSource: true, canOpenAsMain: false })
    ])
  })

  test('projects default Invisible files and the unique Focus file into Typst tree items', () => {
    const rootPath = '/project'
    const mainFilePath = `${rootPath}/main.typ`
    const templateFilePath = `${rootPath}/template.typ`
    const chapterFilePath = `${rootPath}/chapter.typ`
    const workspace = createWorkspaceState({
      rootPath,
      mainFilePath,
      files: {
        [mainFilePath]: 'Main',
        [templateFilePath]: 'Template',
        [chapterFilePath]: 'Chapter'
      }
    })

    const model = createWorkspaceSidebarModel({
      workspaces: [workspace],
      documentFileNavigationPolicy: {
        focusFilePath: chapterFilePath,
        visibilityOverrides: {}
      }
    })
    const files = model.workspaces[0]?.files ?? []

    expect(files.find((file) => file.path === templateFilePath)).toMatchObject({
      isDocumentInvisible: true,
      isDocumentFocus: false
    })
    expect(files.find((file) => file.path === chapterFilePath)).toMatchObject({
      isDocumentInvisible: false,
      isDocumentFocus: true
    })
  })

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
      rootPath: '/Users/example/workspace/paper',
      mainFilePath: '/Users/example/workspace/paper/main.typ',
      files: {
        '/Users/example/workspace/paper/main.typ': '= Paper\n',
        '/Users/example/workspace/paper/chapters/intro.typ': '= Intro\n'
      },
      resources: {
        '/Users/example/workspace/paper/images/cover.svg': {
          path: '/Users/example/workspace/paper/images/cover.svg',
          kind: 'image',
          contentsBase64: 'PHN2ZyAvPg=='
        }
      }
    })

    const model = createWorkspaceSidebarModel({
      workspaces: [untitled, project],
      activeWorkspaceRootPath: project.rootPath,
      activeFilePath: '/Users/example/workspace/paper/chapters/intro.typ',
      isCollapsed: false
    })

    expect(model.isCollapsed).toBe(false)
    expect(model.recentEntries.map((entry) => entry.subtitle)).toEqual(['3 items', '3 items'])
    expect(model.workspaces[0]).toEqual(
      expect.objectContaining({
        rootPath: '/untitled',
        entryCount: 3,
        sourceFileCount: 2,
        resourceCount: 1
      })
    )
    expect(model.workspaces[0]?.treeItems).toEqual([
      expect.objectContaining({
        kind: 'file',
        path: '/untitled/asset.svg',
        relativePath: 'asset.svg',
        fileKind: 'image',
        canOpenAsSource: false,
        canOpenAsMain: false
      }),
      expect.objectContaining({
        kind: 'file',
        path: '/untitled/main.typ',
        fileKind: 'typst',
        canOpenAsSource: true,
        canOpenAsMain: true
      }),
      expect.objectContaining({
        kind: 'file',
        path: '/untitled/notes.typ',
        fileKind: 'typst',
        canOpenAsSource: true,
        canOpenAsMain: true
      })
    ])
    expect(model.workspaces[1]?.treeItems).toEqual([
      expect.objectContaining({ kind: 'folder', relativePath: 'chapters' }),
      expect.objectContaining({
        kind: 'file',
        relativePath: 'chapters/intro.typ',
        fileKind: 'typst',
        isActive: true
      }),
      expect.objectContaining({ kind: 'folder', relativePath: 'images' }),
      expect.objectContaining({
        kind: 'file',
        relativePath: 'images/cover.svg',
        fileKind: 'image',
        canOpenAsSource: false
      }),
      expect.objectContaining({
        kind: 'file',
        relativePath: 'main.typ',
        fileKind: 'typst',
        isMain: true
      })
    ])
  })

  test('prefers persisted recent entries as the first workspace sidebar layer', () => {
    const workspace = createWorkspaceState({
      rootPath: '/Users/example/workspace/paper',
      mainFilePath: '/Users/example/workspace/paper/main.typ',
      files: {
        '/Users/example/workspace/paper/main.typ': '= Paper\n',
        '/Users/example/Desktop/scratch.typ': '= Scratch file\n正文\n',
        '/untitled/main.typ': '= Untitled draft title\n'
      }
    })

    const model = createWorkspaceSidebarModel({
      workspaces: [workspace],
      activeWorkspaceRootPath: workspace.rootPath,
      activeRecentEntryKind: 'workspace',
      recentEntries: [
        {
          kind: 'file',
          rootPath: '/Users/example/Desktop/scratch.typ',
          mainFilePath: '/Users/example/Desktop/scratch.typ',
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
        id: 'workspace:/Users/example/workspace/paper',
        kind: 'workspace',
        label: 'paper',
        title: 'paper',
        pathSummary: '/Users/example/workspace/paper',
        contentSummary: 'Paper',
        rootPath: '/Users/example/workspace/paper',
        mainFilePath: '/Users/example/workspace/paper/main.typ',
        subtitle: 'main.typ',
        isActive: true,
        updatedAt: 30
      },
      {
        id: 'file:/Users/example/Desktop/scratch.typ:/Users/example/Desktop/scratch.typ',
        kind: 'file',
        label: 'scratch.typ',
        title: 'scratch.typ',
        pathSummary: '/Users/example/Desktop/scratch.typ',
        contentSummary: 'Scratch file',
        rootPath: '/Users/example/Desktop/scratch.typ',
        mainFilePath: '/Users/example/Desktop/scratch.typ',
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

  test('keeps a same-directory Folder entry clickable while a standalone file is active', () => {
    const rootPath = '/Users/example/workspace/paper'
    const mainFilePath = `${rootPath}/main.typ`
    const workspace = createWorkspaceState({
      rootPath,
      mainFilePath,
      files: {
        [mainFilePath]: '= Paper\n'
      }
    })

    const model = createWorkspaceSidebarModel({
      workspaces: [workspace],
      activeWorkspaceRootPath: rootPath,
      activeRecentEntryKind: 'file',
      recentEntries: [
        {
          kind: 'file',
          rootPath: mainFilePath,
          mainFilePath,
          label: 'main.typ',
          updatedAt: 20
        },
        {
          kind: 'workspace',
          rootPath,
          mainFilePath,
          label: 'paper',
          updatedAt: 10
        }
      ]
    })

    expect(model.recentEntries.map(({ kind, isActive }) => ({ kind, isActive }))).toEqual([
      { kind: 'file', isActive: true },
      { kind: 'workspace', isActive: false }
    ])
  })

  test('keeps a renamed Draft active after switching to its virtual root', () => {
    const firstDraftRootPath = '/drafts/20260710-101010'
    const firstDraftMainFilePath = `${firstDraftRootPath}/main.typ`
    const secondDraftRootPath = '/drafts/20260710-102020'
    const secondDraftMainFilePath = `${secondDraftRootPath}/main.typ`
    const workspace = createWorkspaceState({
      rootPath: secondDraftRootPath,
      mainFilePath: secondDraftMainFilePath,
      files: {
        [secondDraftMainFilePath]: '= Second draft\n'
      }
    })

    const model = createWorkspaceSidebarModel({
      workspaces: [workspace],
      activeWorkspaceRootPath: secondDraftRootPath,
      activeRecentEntryKind: 'untitled',
      recentEntries: [
        {
          kind: 'untitled',
          rootPath: firstDraftRootPath,
          mainFilePath: firstDraftMainFilePath,
          label: 'Research notes',
          updatedAt: 10
        },
        {
          kind: 'untitled',
          rootPath: secondDraftRootPath,
          mainFilePath: `${secondDraftRootPath}/previous-main.typ`,
          label: 'Lecture draft',
          updatedAt: 20
        }
      ]
    })

    expect(model.recentEntries.map(({ title, isActive }) => ({ title, isActive }))).toEqual([
      { title: 'Lecture draft', isActive: true },
      { title: 'Research notes', isActive: false }
    ])
  })

  test('uses the host workspace name while browsing and after selecting a main file', () => {
    const rootPath = '/workspaces/opaque-identity'
    const mainFilePath = `${rootPath}/main.typ`
    const workspace = createWorkspaceState({ rootPath, mainFilePath, files: { [mainFilePath]: '= Notes' } })
    const recentEntries = [{ kind: 'workspace' as const, rootPath, mainFilePath: null, label: '研究项目', updatedAt: 1 }]
    expect(createWorkspaceSidebarModel({ workspaces: [workspace], recentEntries }).workspaces[0]?.label).toBe('研究项目')
    expect(createWorkspaceSidebarModel({ workspaces: [], recentEntries, browsingWorkspace: {
      rootPath, mainFilePath: null, activeSourceFilePath: null, files: {}, resources: {}
    } }).workspaces[0]?.label).toBe('研究项目')
  })

  test('treats an empty persisted recent list as intentionally empty', () => {
    const workspace = createWorkspaceState({
      rootPath: '/Users/example/workspace/paper',
      mainFilePath: '/Users/example/workspace/paper/main.typ',
      files: {
        '/Users/example/workspace/paper/main.typ': '= Paper\n'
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
          rootPath: '/Users/example/workspace/book',
          mainFilePath: null,
          label: 'book',
          updatedAt: 40
        }
      ]
    })

    expect(model.recentEntries).toEqual([
      {
        id: 'workspace:/Users/example/workspace/book',
        kind: 'workspace',
        label: 'book',
        title: 'book',
        pathSummary: '/Users/example/workspace/book',
        contentSummary: null,
        rootPath: '/Users/example/workspace/book',
        mainFilePath: null,
        subtitle: 'No main file',
        isActive: false,
        updatedAt: 40
      }
    ])
  })

  test('shows a browsing workspace file tree before a main file is selected', () => {
    const materializedWorkspace = createWorkspaceState({
      rootPath: '/Users/example/workspace/book',
      mainFilePath: '/Users/example/workspace/book/main.typ',
      files: {
        '/Users/example/workspace/book/main.typ': '= Previous main\n'
      }
    })
    const model = createWorkspaceSidebarModel({
      workspaces: [materializedWorkspace],
      browsingWorkspace: {
        rootPath: '/Users/example/workspace/book',
        mainFilePath: null,
        activeSourceFilePath: null,
        files: {
          '/Users/example/workspace/book/main.typ': {
            path: '/Users/example/workspace/book/main.typ',
            contents: '= Main\n'
          },
          '/Users/example/workspace/book/chapters/one.typ': {
            path: '/Users/example/workspace/book/chapters/one.typ',
            contents: '= One\n'
          }
        },
        resources: {}
      },
      activeWorkspaceRootPath: '/Users/example/workspace/book',
      activeRecentEntryKind: 'workspace',
      recentEntries: [
        {
          kind: 'workspace',
          rootPath: '/Users/example/workspace/book',
          mainFilePath: null,
          label: 'book',
          updatedAt: 40
        }
      ]
    })

    expect(model.recentEntries[0]?.isActive).toBe(true)
    expect(model.workspaces).toHaveLength(1)
    expect(model.workspaces[0]).toEqual(
      expect.objectContaining({
        rootPath: '/Users/example/workspace/book',
        mainFilePath: null,
        isActive: true,
        sourceFileCount: 2
      })
    )
    expect(model.workspaces[0]?.treeItems).toEqual([
      expect.objectContaining({
        kind: 'folder',
        path: '/Users/example/workspace/book/chapters',
        relativePath: 'chapters'
      }),
      expect.objectContaining({
        kind: 'file',
        path: '/Users/example/workspace/book/chapters/one.typ',
        relativePath: 'chapters/one.typ',
        fileKind: 'typst',
        canOpenAsSource: true,
        canOpenAsMain: true
      }),
      expect.objectContaining({
        kind: 'file',
        path: '/Users/example/workspace/book/main.typ',
        relativePath: 'main.typ',
        fileKind: 'typst',
        canOpenAsSource: true,
        canOpenAsMain: true
      })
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
      rootPath: '/Users/example/workspace/book',
      mainFilePath: '/Users/example/workspace/book/main.typ',
      files: {
        '/Users/example/workspace/book/main.typ': '= Main\n',
        '/Users/example/workspace/book/chapter.typ': '= Chapter\n'
      }
    })

    const switched = setWorkspaceMainFile(
      workspace,
      '/Users/example/workspace/book/chapter.typ'
    )

    expect(switched).toEqual({
      ...workspace,
      mainFilePath: '/Users/example/workspace/book/chapter.typ'
    })
    expect(switched.sourceRevision).toBe(workspace.sourceRevision)
    expect(switched.renderGeneration).toBe(workspace.renderGeneration)
  })

  test('builds folder-aware file tree entries for Monaco-ready workspace navigation', () => {
    const workspace = createWorkspaceState({
      rootPath: '/Users/example/workspace/paper',
      mainFilePath: '/Users/example/workspace/paper/main.typ',
      files: {
        '/Users/example/workspace/paper/aaa.typ': '= Aaa\n',
        '/Users/example/workspace/paper/main.typ': '= Paper\n',
        '/Users/example/workspace/paper/chapters/intro.typ': '= Intro\n',
        '/Users/example/workspace/paper/chapters/methods/overview.typ': '= Methods\n',
        '/Users/example/workspace/paper/notes.md': '# Notes\n'
      }
    })

    const model = createWorkspaceSidebarModel({
      workspaces: [workspace],
      activeFilePath: '/Users/example/workspace/paper/chapters/intro.typ'
    })

    expect(model.workspaces[0]?.treeItems).toEqual([
      expect.objectContaining({ kind: 'folder', relativePath: 'chapters' }),
      expect.objectContaining({ kind: 'folder', relativePath: 'chapters/methods' }),
      expect.objectContaining({
        kind: 'file',
        relativePath: 'chapters/methods/overview.typ',
        fileKind: 'typst',
        canOpenAsSource: true,
        canOpenAsMain: true
      }),
      expect.objectContaining({
        kind: 'file',
        relativePath: 'chapters/intro.typ',
        fileKind: 'typst',
        canOpenAsSource: true,
        canOpenAsMain: true,
        isActive: true
      }),
      expect.objectContaining({
        kind: 'file',
        relativePath: 'aaa.typ',
        fileKind: 'typst',
        canOpenAsSource: true,
        canOpenAsMain: true
      }),
      expect.objectContaining({
        kind: 'file',
        relativePath: 'main.typ',
        fileKind: 'typst',
        canOpenAsSource: true,
        canOpenAsMain: true,
        isMain: true
      }),
      expect.objectContaining({
        kind: 'file',
        relativePath: 'notes.md',
        fileKind: 'other',
        canOpenAsSource: true,
        canOpenAsMain: false
      })
    ])
  })

  test('preserves Windows host paths when materializing file-tree folders', () => {
    const rootPath = 'C:\\Users\\Orange X\\文档 工作区'
    const mainFilePath = `${rootPath}\\main.typ`
    const chapterFilePath = 'c:\\users\\orange x\\文档 工作区\\chapters\\one.typ'
    const workspace = createWorkspaceState({
      rootPath,
      mainFilePath,
      files: {
        [mainFilePath]: '= Main\n',
        [chapterFilePath]: '= One\n'
      }
    })

    const model = createWorkspaceSidebarModel({
      workspaces: [workspace],
      workspaceFolderPaths: [`${rootPath}\\assets\\images`]
    })

    expect(model.workspaces[0]?.label).toBe('文档 工作区')
    expect(model.workspaces[0]?.treeItems).toEqual([
      expect.objectContaining({
        kind: 'folder',
        path: `${rootPath}\\assets`,
        relativePath: 'assets'
      }),
      expect.objectContaining({
        kind: 'folder',
        path: `${rootPath}\\assets\\images`,
        relativePath: 'assets/images'
      }),
      expect.objectContaining({
        kind: 'folder',
        path: `${rootPath}\\chapters`,
        relativePath: 'chapters'
      }),
      expect.objectContaining({
        kind: 'file',
        path: chapterFilePath,
        relativePath: 'chapters/one.typ'
      }),
      expect.objectContaining({
        kind: 'file',
        path: mainFilePath,
        relativePath: 'main.typ'
      })
    ])
  })

  test('keeps empty workspace folders visible in the file tree', () => {
    const workspace = createWorkspaceState({
      rootPath: '/Users/example/workspace/paper',
      mainFilePath: '/Users/example/workspace/paper/main.typ',
      files: {
        '/Users/example/workspace/paper/main.typ': '= Paper\n'
      }
    })

    const model = createWorkspaceSidebarModel({
      workspaces: [workspace],
      workspaceFolderPaths: [
        '/Users/example/workspace/paper/assets',
        '/Users/example/workspace/paper/chapters/drafts'
      ]
    })

    expect(model.workspaces[0]?.treeItems).toEqual([
      expect.objectContaining({ kind: 'folder', relativePath: 'assets' }),
      expect.objectContaining({ kind: 'folder', relativePath: 'chapters' }),
      expect.objectContaining({ kind: 'folder', relativePath: 'chapters/drafts' }),
      expect.objectContaining({ kind: 'file', relativePath: 'main.typ' })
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
        rootPath: '/Users/example/workspace/paper',
        mainFilePath: '/Users/example/workspace/paper/main.typ',
        files: {
          '/Users/example/workspace/paper/main.typ': '= Main\n',
          '/Users/example/workspace/paper/notes.typ': '= Notes\n',
          '/Users/example/workspace/paper/readme.md': '# Notes\n'
        },
        resources: {
          '/Users/example/workspace/paper/data.csv': {
            path: '/Users/example/workspace/paper/data.csv',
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
