// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { WorkspaceSidebar } from '../../../src/renderer/src/workspace/sidebar-ui'
import type {
  WorkspaceSidebarModel,
  WorkspaceSidebarRecentEntry
} from '../../../src/renderer/src/workspace/ui-model'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let mountedRoots: Array<() => void> = []

afterEach(() => {
  act(() => {
    for (const unmount of mountedRoots.splice(0)) {
      unmount()
    }
  })
})

describe('WorkspaceSidebar', () => {
  test('keeps single-file and untitled recent entries in Workspaces while folders open Files', () => {
    const onOpenRecentEntry = vi.fn()
    const onCreateDraft = vi.fn()
    const onDeleteRecentEntry = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)

    act(() => {
      const root = createRoot(container)
      mountedRoots.push(() => {
        root.unmount()
        container.remove()
      })
      root.render(
        <WorkspaceSidebar
          model={createSidebarModel([
            createRecentEntry({ kind: 'file', label: 'chapter.typ', updatedAt: 30 }),
            createRecentEntry({ kind: 'untitled', label: 'Untitled', updatedAt: 20 }),
            createRecentEntry({ kind: 'workspace', label: 'paper', updatedAt: 10 })
          ])}
          onRequestOpenItem={vi.fn()}
          onCreateDraft={onCreateDraft}
          onOpenRecentEntry={onOpenRecentEntry}
          onDeleteRecentEntry={onDeleteRecentEntry}
          onOpenSourceFile={vi.fn()}
          onSwitchMainFile={vi.fn()}
        />
      )
    })

    expect(screenText(container)).toContain('Workspaces')
    expect(container.querySelectorAll('.workspaceSidebarHeader [data-sidebar-view-toggle]')).toHaveLength(1)
    expect(container.querySelector('.workspaceSidebarHeader [data-sidebar-view-button]')).toBeNull()
    expect(container.querySelector('.workspaceSidebarFooter')).toBeNull()
    expect(screenText(container)).not.toContain('Documents')
    expect(container.querySelector('[data-workspace-action="new-draft-row"]')).toBeNull()
    expect(container.querySelector('[data-workspace-action="open-file"]')).toBeNull()
    expect(container.querySelector('[data-workspace-action="open-folder"]')).toBeNull()
    expect(container.querySelector('.workspaceRecentCreateSlot [data-workspace-action="open-item"]')).toBeTruthy()
    expect(container.querySelector('.workspaceSidebarHeader [data-workspace-action="new-draft"]')).toBeNull()
    expect(container.querySelector('.workspaceRecentCreateSlot [data-workspace-action="new-draft"]')).toBeTruthy()

    click(container, '[data-recent-kind="file"]')
    expect(onOpenRecentEntry).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: 'file', label: 'chapter.typ' })
    )
    expect(screenText(container)).toContain('Workspaces')
    expect(screenText(container)).not.toContain('Files')

    click(container, '.workspaceRecentCreateSlot [data-workspace-action="new-draft"]')
    expect(onCreateDraft).toHaveBeenCalledTimes(1)
    expect(screenText(container)).toContain('Workspaces')

    click(container, '[data-recent-kind="untitled"]')
    expect(onOpenRecentEntry).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: 'untitled', label: 'Untitled' })
    )
    expect(screenText(container)).toContain('Workspaces')
    expect(screenText(container)).not.toContain('Files')

    click(container, '[data-recent-kind="workspace"]')
    expect(onOpenRecentEntry).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: 'workspace', label: 'paper' })
    )
    expect(screenText(container)).toContain('Files')
  })

  test('cycles the single sidebar view button without showing three permanent buttons', () => {
    const container = document.createElement('div')
    document.body.append(container)

    act(() => {
      const root = createRoot(container)
      mountedRoots.push(() => {
        root.unmount()
        container.remove()
      })
      root.render(
        <WorkspaceSidebar
          model={createSidebarModel([
            createRecentEntry({ kind: 'workspace', label: 'paper', updatedAt: 20, isActive: true })
          ])}
          onRequestOpenItem={vi.fn()}
          onCreateDraft={vi.fn()}
          onOpenRecentEntry={vi.fn()}
          onDeleteRecentEntry={vi.fn()}
          onOpenSourceFile={vi.fn()}
          onSwitchMainFile={vi.fn()}
        />
      )
    })

    expect(screenText(container)).toContain('Files')
    click(container, '[data-sidebar-view-toggle]')
    expect(screenText(container)).toContain('Workspaces')
    expect(screenText(container)).not.toContain('Outline')
    click(container, '[data-sidebar-view-toggle]')
    expect(screenText(container)).toContain('Files')
  })

  test('uses icon rows and separates source-file open from main-file switch in Files view', () => {
    const onOpenSourceFile = vi.fn()
    const onSwitchMainFile = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)

    act(() => {
      const root = createRoot(container)
      mountedRoots.push(() => {
        root.unmount()
        container.remove()
      })
      root.render(
        <WorkspaceSidebar
          model={{
            isCollapsed: false,
            recentEntries: [
              createRecentEntry({
                kind: 'workspace',
                label: 'paper',
                updatedAt: 20,
                isActive: true
              })
            ],
            workspaces: [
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
                entryCount: 3,
                mainFilePath: '/Users/orangex4/workspace/paper/main.typ',
                files: [],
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
                    path: '/Users/orangex4/workspace/paper/main.typ',
                    name: 'main.typ',
                    relativePath: 'main.typ',
                    depth: 0,
                    isMain: true,
                    isActive: true,
                    canOpenAsSource: true,
                    canOpenAsMain: true,
                    fileKind: 'typst'
                  },
                  {
                    kind: 'file',
                    path: '/Users/orangex4/workspace/paper/chapters/intro.typ',
                    name: 'intro.typ',
                    relativePath: 'chapters/intro.typ',
                    depth: 1,
                    isMain: false,
                    isActive: false,
                    canOpenAsSource: true,
                    canOpenAsMain: true,
                    fileKind: 'typst'
                  },
                  {
                    kind: 'folder',
                    path: '/Users/orangex4/workspace/paper/images',
                    name: 'images',
                    relativePath: 'images',
                    depth: 0,
                    isExpanded: true
                  },
                  {
                    kind: 'file',
                    path: '/Users/orangex4/workspace/paper/images/logo.svg',
                    name: 'logo.svg',
                    relativePath: 'images/logo.svg',
                    depth: 1,
                    isMain: false,
                    isActive: false,
                    canOpenAsSource: false,
                    canOpenAsMain: false,
                    fileKind: 'image'
                  }
                ],
                resources: [
                  {
                    path: '/Users/orangex4/workspace/paper/images/logo.svg',
                    name: 'logo.svg',
                    relativePath: 'images/logo.svg',
                    kind: 'image'
                  }
                ]
              }
            ]
          }}
          onRequestOpenItem={vi.fn()}
          onCreateDraft={vi.fn()}
          onOpenRecentEntry={vi.fn()}
          onDeleteRecentEntry={vi.fn()}
          onOpenSourceFile={onOpenSourceFile}
          onSwitchMainFile={onSwitchMainFile}
        />
      )
    })

    expect(screenText(container)).toContain('Files')
    expect(container.querySelector('.workspaceTreeIconFolder')).toBeTruthy()
    expect(container.querySelectorAll('[data-workspace-file-icon="typst"]')).toHaveLength(1)
    expect(container.querySelector('[data-workspace-file-icon="image"]')).toBeNull()
    expect(container.querySelector('.workspaceResourceTree')).toBeNull()

    click(container, '[title="chapters"]')
    click(container, '[title="chapters/intro.typ"]')
    expect(onOpenSourceFile).toHaveBeenCalledWith(
      '/Users/orangex4/workspace/paper/chapters/intro.typ'
    )
    expect(onSwitchMainFile).not.toHaveBeenCalled()

    doubleClick(container, '[title="chapters/intro.typ"]')
    expect(onSwitchMainFile).toHaveBeenCalledWith(
      '/Users/orangex4/workspace/paper/chapters/intro.typ'
    )
  })

  test('keeps the sidebar in Workspaces when the active recent item is not a workspace', () => {
    const container = document.createElement('div')
    document.body.append(container)

    act(() => {
      const root = createRoot(container)
      mountedRoots.push(() => {
        root.unmount()
        container.remove()
      })
      root.render(
        <WorkspaceSidebar
          model={createSidebarModel([
            createRecentEntry({ kind: 'file', label: 'scratch.typ', updatedAt: 20, isActive: true })
          ])}
          onRequestOpenItem={vi.fn()}
          onCreateDraft={vi.fn()}
          onOpenRecentEntry={vi.fn()}
          onDeleteRecentEntry={vi.fn()}
          onOpenSourceFile={vi.fn()}
          onSwitchMainFile={vi.fn()}
        />
      )
    })

    expect(screenText(container)).toContain('Workspaces')
    click(container, '[data-sidebar-view-toggle]')
    expect(screenText(container)).toContain('Workspaces')
    expect(screenText(container)).not.toContain('Files')
    expect(screenText(container)).not.toContain('Outline')
  })

  test('asks for confirmation before removing a draft recent row', () => {
    const onOpenRecentEntry = vi.fn()
    const onDeleteRecentEntry = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)

    act(() => {
      const root = createRoot(container)
      mountedRoots.push(() => {
        root.unmount()
        container.remove()
      })
      root.render(
        <WorkspaceSidebar
          model={createSidebarModel([
            createRecentEntry({ kind: 'untitled', label: 'Untitled', updatedAt: 20 })
          ])}
          onRequestOpenItem={vi.fn()}
          onCreateDraft={vi.fn()}
          onOpenRecentEntry={onOpenRecentEntry}
          onDeleteRecentEntry={onDeleteRecentEntry}
          onOpenSourceFile={vi.fn()}
          onSwitchMainFile={vi.fn()}
        />
      )
    })

    click(container, '[data-workspace-action="delete-recent"]')
    expect(onDeleteRecentEntry).not.toHaveBeenCalled()
    expect(screenText(container)).toContain('Delete this Untitled?')
    expect(screenText(container)).toContain('Delete')
    expect(
      container
        .querySelector('[data-workspace-action="confirm-delete-recent"]')
        ?.getAttribute('data-destructive')
    ).toBe('true')

    click(container, '[data-workspace-action="cancel-delete-recent"]')
    expect(onDeleteRecentEntry).not.toHaveBeenCalled()
    expect(screenText(container)).not.toContain('Delete this Untitled?')

    click(container, '[data-workspace-action="delete-recent"]')
    click(container, '[data-workspace-action="confirm-delete-recent"]')
    expect(onDeleteRecentEntry).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'untitled', label: 'Untitled' })
    )
    expect(onOpenRecentEntry).not.toHaveBeenCalled()
  })

  test('confirms file and workspace removal as a Recents-only action', () => {
    const onDeleteRecentEntry = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)

    act(() => {
      const root = createRoot(container)
      mountedRoots.push(() => {
        root.unmount()
        container.remove()
      })
      root.render(
        <WorkspaceSidebar
          model={createSidebarModel([
            createRecentEntry({
              kind: 'workspace',
              label: 'paper',
              updatedAt: 20,
              isActive: true
            })
          ])}
          onRequestOpenItem={vi.fn()}
          onCreateDraft={vi.fn()}
          onOpenRecentEntry={vi.fn()}
          onDeleteRecentEntry={onDeleteRecentEntry}
          onOpenSourceFile={vi.fn()}
          onSwitchMainFile={vi.fn()}
        />
      )
    })

    click(container, '[data-sidebar-view-toggle]')
    expect(screenText(container)).toContain('Workspaces')

    click(container, '[data-workspace-action="delete-recent"]')
    expect(screenText(container)).toContain('Remove from Recents?')
    expect(screenText(container)).toContain('This does not delete files on disk.')
    expect(screenText(container)).toContain('Remove from Recents')
    expect(
      container
        .querySelector('[data-workspace-action="confirm-delete-recent"]')
        ?.getAttribute('data-destructive')
    ).toBe('false')

    click(container, '[data-workspace-action="confirm-delete-recent"]')
    expect(onDeleteRecentEntry).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'workspace', label: 'paper', isActive: true })
    )
  })

  test('does not reopen the already active recent row', () => {
    const onOpenRecentEntry = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)

    act(() => {
      const root = createRoot(container)
      mountedRoots.push(() => {
        root.unmount()
        container.remove()
      })
      root.render(
        <WorkspaceSidebar
          model={createSidebarModel([
            createRecentEntry({
              kind: 'workspace',
              label: 'paper',
              updatedAt: 20,
              isActive: true
            })
          ])}
          onRequestOpenItem={vi.fn()}
          onCreateDraft={vi.fn()}
          onOpenRecentEntry={onOpenRecentEntry}
          onDeleteRecentEntry={vi.fn()}
          onOpenSourceFile={vi.fn()}
          onSwitchMainFile={vi.fn()}
        />
      )
    })

    click(container, '[data-sidebar-view-toggle]')
    expect(screenText(container)).toContain('Workspaces')

    const activeButton = container.querySelector<HTMLButtonElement>('[data-recent-kind="workspace"]')
    expect(activeButton?.disabled).toBe(true)
    click(container, '[data-recent-kind="workspace"]')
    expect(onOpenRecentEntry).not.toHaveBeenCalled()
    expect(screenText(container)).toContain('Workspaces')
  })

  test('opens the unified file-or-folder picker from the recent tail slot', async () => {
    const onRequestOpenItem = vi.fn<() => Promise<'file' | 'workspace' | null>>()
      .mockResolvedValueOnce('file')
      .mockResolvedValueOnce('workspace')
    const container = document.createElement('div')
    document.body.append(container)

    await act(async () => {
      const root = createRoot(container)
      mountedRoots.push(() => {
        root.unmount()
        container.remove()
      })
      root.render(
        <WorkspaceSidebar
          model={createSidebarModel([
            createRecentEntry({ kind: 'workspace', label: 'paper', updatedAt: 20, isActive: true })
          ])}
          onRequestOpenItem={onRequestOpenItem}
          onCreateDraft={vi.fn()}
          onOpenRecentEntry={vi.fn()}
          onDeleteRecentEntry={vi.fn()}
          onOpenSourceFile={vi.fn()}
          onSwitchMainFile={vi.fn()}
        />
      )
    })

    await clickAsync(container, '[data-sidebar-view-toggle]')
    expect(screenText(container)).toContain('Workspaces')

    await clickAsync(container, '.workspaceRecentCreateSlot [data-workspace-action="open-item"]')
    expect(onRequestOpenItem).toHaveBeenCalledTimes(1)
    expect(screenText(container)).toContain('Workspaces')

    await clickAsync(container, '.workspaceRecentCreateSlot [data-workspace-action="open-item"]')
    expect(onRequestOpenItem).toHaveBeenCalledTimes(2)
    expect(screenText(container)).toContain('Files')
  })

  test('searches recent workspaces and file tree entries separately', () => {
    const container = document.createElement('div')
    document.body.append(container)

    act(() => {
      const root = createRoot(container)
      mountedRoots.push(() => {
        root.unmount()
        container.remove()
      })
      root.render(
        <WorkspaceSidebar
          model={createFileTreeSidebarModel()}
          onRequestOpenItem={vi.fn()}
          onCreateDraft={vi.fn()}
          onOpenRecentEntry={vi.fn()}
          onDeleteRecentEntry={vi.fn()}
          onOpenSourceFile={vi.fn()}
          onSwitchMainFile={vi.fn()}
        />
      )
    })

    expect(screenText(container)).toContain('Files')
    click(container, '[data-sidebar-view-toggle]')
    click(container, '[data-sidebar-icon="search"]')
    changeInput(container, '[data-testid="workspace-search-input"]', 'scratch')

    expect(screenText(container)).toContain('scratch.typ')
    expect(screenText(container)).not.toContain('paper')

    click(container, '[data-sidebar-view-toggle]')
    changeInput(container, '[data-testid="file-tree-search-input"]', 'logo')

    expect(screenText(container)).toContain('logo.svg')
    expect(screenText(container)).toContain('images')
    expect(screenText(container)).not.toContain('intro.typ')
  })

  test('keeps folders collapsed by default and expands them on click', () => {
    const container = document.createElement('div')
    document.body.append(container)

    act(() => {
      const root = createRoot(container)
      mountedRoots.push(() => {
        root.unmount()
        container.remove()
      })
      root.render(
        <WorkspaceSidebar
          model={createFileTreeSidebarModel()}
          onRequestOpenItem={vi.fn()}
          onCreateDraft={vi.fn()}
          onOpenRecentEntry={vi.fn()}
          onDeleteRecentEntry={vi.fn()}
          onOpenSourceFile={vi.fn()}
          onSwitchMainFile={vi.fn()}
        />
      )
    })

    expect(screenText(container)).not.toContain('intro.typ')
    click(container, '[title="chapters"]')
    expect(screenText(container)).toContain('intro.typ')
    click(container, '[title="chapters"]')
    expect(screenText(container)).not.toContain('intro.typ')
  })

  test('expands ancestor folders for the active source file but still lets users close them', () => {
    const model = createFileTreeSidebarModel()
    const workspace = model.workspaces[0]
    expect(workspace).toBeTruthy()
    if (!workspace) {
      return
    }

    const nestedActiveFilePath = `${workspace.rootPath}/chapters/methods/overview.typ`
    const nextActiveFilePath = `${workspace.rootPath}/appendix/notes.typ`
    workspace.treeItems = [
      {
        kind: 'folder',
        path: `${workspace.rootPath}/chapters`,
        name: 'chapters',
        relativePath: 'chapters',
        depth: 0,
        isExpanded: true
      },
      {
        kind: 'folder',
        path: `${workspace.rootPath}/chapters/methods`,
        name: 'methods',
        relativePath: 'chapters/methods',
        depth: 1,
        isExpanded: true
      },
      {
        kind: 'file',
        path: nestedActiveFilePath,
        name: 'overview.typ',
        relativePath: 'chapters/methods/overview.typ',
        depth: 2,
        isMain: false,
        isActive: true,
        canOpenAsSource: true,
        canOpenAsMain: true,
        fileKind: 'typst'
      },
      {
        kind: 'folder',
        path: `${workspace.rootPath}/appendix`,
        name: 'appendix',
        relativePath: 'appendix',
        depth: 0,
        isExpanded: true
      },
      {
        kind: 'file',
        path: nextActiveFilePath,
        name: 'notes.typ',
        relativePath: 'appendix/notes.typ',
        depth: 1,
        isMain: false,
        isActive: false,
        canOpenAsSource: true,
        canOpenAsMain: true,
        fileKind: 'typst'
      }
    ]
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    const renderSidebar = (): void => {
      root.render(
        <WorkspaceSidebar
          model={model}
          onRequestOpenItem={vi.fn()}
          onCreateDraft={vi.fn()}
          onOpenRecentEntry={vi.fn()}
          onDeleteRecentEntry={vi.fn()}
          onOpenSourceFile={vi.fn()}
          onSwitchMainFile={vi.fn()}
        />
      )
    }

    act(() => {
      mountedRoots.push(() => {
        root.unmount()
        container.remove()
      })
      renderSidebar()
    })

    expect(screenText(container)).toContain('methods')
    expect(screenText(container)).toContain('overview.typ')
    expect(screenText(container)).not.toContain('notes.typ')
    expect(
      container
        .querySelector('[title="chapters/methods/overview.typ"]')
        ?.getAttribute('data-active')
    ).toBe('true')

    click(container, '[title="chapters"]')
    expect(screenText(container)).not.toContain('methods')
    expect(screenText(container)).not.toContain('overview.typ')
    expect(container.querySelector('[title="chapters"]')?.getAttribute('data-active')).toBe('true')

    workspace.treeItems = workspace.treeItems.map((item) =>
      item.kind === 'file'
        ? { ...item, isActive: item.path === nextActiveFilePath }
        : item
    )
    act(renderSidebar)

    expect(screenText(container)).toContain('notes.typ')
    expect(screenText(container)).not.toContain('methods')
    expect(
      container.querySelector('[title="appendix/notes.typ"]')?.getAttribute('data-active')
    ).toBe('true')
    expect(container.querySelector('[title="chapters"]')?.getAttribute('data-active')).toBe(
      'false'
    )
  })

  test('opens a file tree context menu with real action callbacks', () => {
    const onCreateWorkspaceEntry = vi.fn()
    const onRenameWorkspaceEntry = vi.fn()
    const onDeleteWorkspaceEntry = vi.fn()
    const onRevealWorkspacePath = vi.fn()
    const onShowWorkspacePathInfo = vi.fn()
    const onOpenWorkspacePath = vi.fn()
    const onCopyWorkspaceText = vi.fn()
    const promptSpy = vi.fn(() => 'created.typ')
    const confirmSpy = vi.fn(() => true)
    Object.defineProperty(window, 'prompt', {
      value: promptSpy,
      configurable: true
    })
    Object.defineProperty(window, 'confirm', {
      value: confirmSpy,
      configurable: true
    })
    const container = document.createElement('div')
    document.body.append(container)

    act(() => {
      const root = createRoot(container)
      mountedRoots.push(() => {
        root.unmount()
        container.remove()
      })
      root.render(
        <WorkspaceSidebar
          model={createFileTreeSidebarModel()}
          onRequestOpenItem={vi.fn()}
          onCreateDraft={vi.fn()}
          onOpenRecentEntry={vi.fn()}
          onDeleteRecentEntry={vi.fn()}
          onOpenSourceFile={vi.fn()}
          onSwitchMainFile={vi.fn()}
          onCreateWorkspaceEntry={onCreateWorkspaceEntry}
          onRenameWorkspaceEntry={onRenameWorkspaceEntry}
          onDeleteWorkspaceEntry={onDeleteWorkspaceEntry}
          onRevealWorkspacePath={onRevealWorkspacePath}
          onShowWorkspacePathInfo={onShowWorkspacePathInfo}
          onOpenWorkspacePath={onOpenWorkspacePath}
          onCopyWorkspaceText={onCopyWorkspaceText}
        />
      )
    })

    contextMenu(container, '[title="chapters"]')
    expect(screenText(container)).toContain('New file')
    expect(screenText(container)).toContain('New folder')
    expect(screenText(container)).toContain('Reveal in File Manager')
    expect(screenText(container)).toContain('Show info')
    expect(screenText(container)).toContain('Open with default application')
    expect(screenText(container)).toContain('Copy full path')
    expect(screenText(container)).toContain('Copy relative path')

    click(container, '.workspaceContextMenuButton')
    expect(onCreateWorkspaceEntry).toHaveBeenCalledWith({
      rootPath: '/Users/orangex4/workspace/paper',
      currentMainFilePath: '/Users/orangex4/workspace/paper/main.typ',
      parentPath: '/Users/orangex4/workspace/paper/chapters',
      name: 'created.typ',
      kind: 'file'
    })

    promptSpy.mockReturnValue('renamed.typ')
    click(container, '[title="chapters"]')
    contextMenu(container, '[title="chapters/intro.typ"]')
    clickByText(container, 'Rename')
    expect(onRenameWorkspaceEntry).toHaveBeenCalledWith({
      rootPath: '/Users/orangex4/workspace/paper',
      currentMainFilePath: '/Users/orangex4/workspace/paper/main.typ',
      path: '/Users/orangex4/workspace/paper/chapters/intro.typ',
      name: 'renamed.typ'
    })

    contextMenu(container, '[title="chapters/intro.typ"]')
    clickByText(container, 'Delete')
    expect(onDeleteWorkspaceEntry).toHaveBeenCalledWith({
      rootPath: '/Users/orangex4/workspace/paper',
      currentMainFilePath: '/Users/orangex4/workspace/paper/main.typ',
      path: '/Users/orangex4/workspace/paper/chapters/intro.typ'
    })

    contextMenu(container, '[title="chapters/intro.typ"]')
    clickByText(container, 'Show info')
    expect(onShowWorkspacePathInfo).toHaveBeenCalledWith(
      '/Users/orangex4/workspace/paper/chapters/intro.typ'
    )

    contextMenu(container, '[title="chapters/intro.typ"]')
    clickByText(container, 'Open with default application')
    expect(onOpenWorkspacePath).toHaveBeenCalledWith(
      '/Users/orangex4/workspace/paper/chapters/intro.typ'
    )

    contextMenu(container, '[title="chapters/intro.typ"]')
    clickByText(container, 'Copy full path')
    expect(onCopyWorkspaceText).toHaveBeenCalledWith(
      '/Users/orangex4/workspace/paper/chapters/intro.typ'
    )

    contextMenu(container, '[title="chapters/intro.typ"]')
    clickByText(container, 'Copy relative path')
    expect(onCopyWorkspaceText).toHaveBeenCalledWith('chapters/intro.typ')

    contextMenu(container, '[title="chapters/intro.typ"]')
    clickByText(container, 'Reveal in File Manager')
    expect(onRevealWorkspacePath).toHaveBeenCalledWith(
      '/Users/orangex4/workspace/paper/chapters/intro.typ'
    )

    Reflect.deleteProperty(window, 'prompt')
    Reflect.deleteProperty(window, 'confirm')
  })

  test('closes the file tree context menu on an outside pointer press or window blur', () => {
    const container = document.createElement('div')
    document.body.append(container)

    act(() => {
      const root = createRoot(container)
      mountedRoots.push(() => {
        root.unmount()
        container.remove()
      })
      root.render(
        <WorkspaceSidebar
          model={createFileTreeSidebarModel()}
          onRequestOpenItem={vi.fn()}
          onCreateDraft={vi.fn()}
          onOpenRecentEntry={vi.fn()}
          onDeleteRecentEntry={vi.fn()}
          onOpenSourceFile={vi.fn()}
          onSwitchMainFile={vi.fn()}
        />
      )
    })

    contextMenu(container, '[title="main.typ"]')
    expect(container.querySelector('.workspaceContextMenu')).toBeTruthy()

    act(() => {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    })
    expect(container.querySelector('.workspaceContextMenu')).toBeNull()

    contextMenu(container, '[title="main.typ"]')
    expect(container.querySelector('.workspaceContextMenu')).toBeTruthy()

    act(() => {
      window.dispatchEvent(new Event('blur'))
    })
    expect(container.querySelector('.workspaceContextMenu')).toBeNull()
  })
})

function createSidebarModel(recentEntries: WorkspaceSidebarRecentEntry[]): WorkspaceSidebarModel {
  return {
    isCollapsed: false,
    recentEntries,
    workspaces: []
  }
}

function createRecentEntry({
  kind,
  label,
  updatedAt,
  isActive = false
}: {
  kind: WorkspaceSidebarRecentEntry['kind']
  label: string
  updatedAt: number
  isActive?: boolean
}): WorkspaceSidebarRecentEntry {
  const rootPath =
    kind === 'workspace'
      ? `/Users/orangex4/workspace/${label}`
      : kind === 'untitled'
        ? '/drafts/20260706-154530'
        : `/Users/orangex4/Desktop/${label}`
  const mainFilePath = kind === 'workspace' || kind === 'untitled' ? `${rootPath}/main.typ` : rootPath

  return {
    id: `${kind}:${rootPath}:${mainFilePath}`,
    kind,
    label,
    title: label,
    pathSummary: rootPath,
    contentSummary: kind === 'workspace' ? null : 'Example document',
    rootPath,
    mainFilePath,
    subtitle: 'main.typ',
    isActive,
    updatedAt
  }
}

function createFileTreeSidebarModel(): WorkspaceSidebarModel {
  return {
    isCollapsed: false,
    recentEntries: [
      createRecentEntry({
        kind: 'workspace',
        label: 'paper',
        updatedAt: 20,
        isActive: true
      }),
      createRecentEntry({ kind: 'file', label: 'scratch.typ', updatedAt: 10 })
    ],
    workspaces: [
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
        entryCount: 3,
        mainFilePath: '/Users/orangex4/workspace/paper/main.typ',
        files: [],
        resources: [
          {
            path: '/Users/orangex4/workspace/paper/images/logo.svg',
            name: 'logo.svg',
            relativePath: 'images/logo.svg',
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
            isActive: false,
            canOpenAsSource: true,
            canOpenAsMain: true,
            fileKind: 'typst'
          },
          {
            kind: 'folder',
            path: '/Users/orangex4/workspace/paper/images',
            name: 'images',
            relativePath: 'images',
            depth: 0,
            isExpanded: true
          },
          {
            kind: 'file',
            path: '/Users/orangex4/workspace/paper/images/logo.svg',
            name: 'logo.svg',
            relativePath: 'images/logo.svg',
            depth: 1,
            isMain: false,
            isActive: false,
            canOpenAsSource: false,
            canOpenAsMain: false,
            fileKind: 'image'
          },
          {
            kind: 'file',
            path: '/Users/orangex4/workspace/paper/main.typ',
            name: 'main.typ',
            relativePath: 'main.typ',
            depth: 0,
            isMain: true,
            isActive: true,
            canOpenAsSource: true,
            canOpenAsMain: true,
            fileKind: 'typst'
          }
        ]
      }
    ]
  }
}

function click(container: HTMLElement, selector: string): void {
  const element = container.querySelector<HTMLElement>(selector)
  expect(element).toBeTruthy()
  act(() => {
    element?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
}

function doubleClick(container: HTMLElement, selector: string): void {
  const element = container.querySelector<HTMLElement>(selector)
  expect(element).toBeTruthy()
  act(() => {
    element?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  })
}

function contextMenu(container: HTMLElement, selector: string): void {
  const element = container.querySelector<HTMLElement>(selector)
  expect(element).toBeTruthy()
  act(() => {
    element?.dispatchEvent(
      new MouseEvent('contextmenu', {
        bubbles: true,
        clientX: 24,
        clientY: 24
      })
    )
  })
}

function changeInput(container: HTMLElement, selector: string, value: string): void {
  const element = container.querySelector<HTMLInputElement>(selector)
  expect(element).toBeTruthy()
  act(() => {
    if (element) {
      const valueSetter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value'
      )?.set
      valueSetter?.call(element, value)
      element.dispatchEvent(new Event('input', { bubbles: true }))
    }
  })
}

function clickByText(container: HTMLElement, text: string): void {
  const element = Array.from(container.querySelectorAll<HTMLElement>('button')).find(
    (button) => button.textContent?.trim() === text
  )
  expect(element).toBeTruthy()
  act(() => {
    element?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
}

async function clickAsync(container: HTMLElement, selector: string): Promise<void> {
  const element = container.querySelector<HTMLElement>(selector)
  expect(element).toBeTruthy()
  await act(async () => {
    element?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
}

function screenText(container: HTMLElement): string {
  return container.textContent ?? ''
}
